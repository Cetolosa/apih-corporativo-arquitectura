/* Contrato de la tabla de Iniciativas por página (docs/contrato-lectura.md). Cálculo de REFERENCIA: recorre toda la cartera.
 * Sirve para fijar la respuesta y comparar contra él la lectura con resumen guardado; no escala por sí solo. */
import { finanzasDe, finanzasConjunto } from '../domain/finanzas.js';
import { T, num, isArr, isObj, type Obj } from '../lib/j.js';
import { vis } from '../domain/lectura.js';
import { palabras, terminos } from '../domain/palabras.js';
import { calculosBase, fasesActivas } from './calculos.js';
import { LIMITE_DEF, LIMITE_MAX } from './listas.js';
import { CATALOGO, MONEDAS, esPropuesta, estaHecha } from '../domain/resumen.js';
import { sinMontos } from '../domain/registros.js';
import { puntajes } from './hallazgos.js';
import { dia, fechaDe } from '../lib/fecha.js';
import { alcance, inisDe, esDe } from './listas.js';
import type { GrupoTablero, PaginaPortafolio, Tolerancia } from '../store/types.js';
import type { Ctx } from '../domain/ctx.js';
import { cmdLectura } from './tipos.js';

type Fila = { id: string; puntaje: number; dias: number; registro: Obj; calc: { avance: number; desv: number }; atrasado: boolean; hitos: { listos: number; total: number; proximo: Obj | null }; prop: boolean; afase: number; fin: string };
type Valor = string | number;
/** Órdenes de la tabla. Los de catálogo (fase, estado, RAG, prioridad) usan el orden del catálogo, no el alfabético. */
const ORDEN: Record<string, (x: Fila, cat: (k: string, v: string | null) => number) => Valor> = {
  id: x => x.id, titulo: x => (T(x.registro, 'titulo') ?? '').toLowerCase().slice(0, 400).trimEnd(), lider: x => T(x.registro, 'lider') ?? '',
  fase: (x, cat) => cat('fase', T(x.registro, 'fase')), estado: (x, cat) => cat('estado', T(x.registro, 'estado')),
  rag: (x, cat) => cat('rag', T(x.registro, 'rag')), prioridad: (x, cat) => cat('prio', T(x.registro, 'prioridad')),
  avance: x => Number(x.calc.avance) || 0, afase: x => x.afase, desv: x => Number(x.calc.desv) || 0,
  hitosn: x => (x.hitos.total ? x.hitos.listos / x.hitos.total : -1), inicioPlan: x => T(x.registro, 'inicioPlan') ?? '', finPlan: x => T(x.registro, 'finPlan') ?? '',
  presupuesto: x => num(x.registro, 'presupuesto'),
  score: x => x.puntaje, dfase: x => x.dias,
};
const comparar = (a: [Valor, string], b: [Valor, string], dir: number): number =>
  (a[0] < b[0] ? -dir : a[0] > b[0] ? dir : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
const lee = (cursor: string, agrupada: boolean): [Valor, string, string?] | null => {
  try {
    const c = JSON.parse(cursor);
    return isArr(c) && c.length === (agrupada ? 3 : 2) ? [c[0] as Valor, String(c[1]), ...(agrupada ? [String(c[2])] : [])] as [Valor, string, string?] : null;
  } catch { return null; }
};
/** Columnas por las que la tabla se agrupa y el largo con que se guardan en el resumen */
const GRUPOS = { area: 400, fase: 100, rag: 40, lider: 200, prioridad: 40, categoria: 100, estado: 40 } as const;
const grupoDe = (j: Obj, g: keyof typeof GRUPOS | ''): string => (g ? (T(j, g) ?? '').slice(0, GRUPOS[g]) : '');

/** Toda la cartera visible con sus cifras (cálculo de referencia) */
async function filasCartera(ctx: Ctx): Promise<Fila[]> {
  const base = await calculosBase(ctx), calc = base.ini as Record<string, Obj>, hoy = await ctx.hoy();
  const capmax = Math.max(1, Math.round(await ctx.cfgNum('capacidadMax')));
  const hitos: Record<string, Obj[]> = {};
  for (const r of await vis(ctx, 'APIH_Hitos')) (hitos[T(r.j, 'ini') ?? ''] ??= []).push({ ...r.j, id: r.id });
  const inis = await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas'), M: Record<string, Obj> = {};
  for (const r of inis) M[r.id] = { ...r.j, _prop: esPropuesta(r.lista, r.j) };
  const pun = puntajes(base, M, inis.map(r => r.id), capmax, await capPersonal(ctx));
  const todas: Fila[] = inis.map(r => {
    const hs = hitos[r.id] ?? [], c = calc[r.id] ?? {};
    const pendientes = hs.filter(h => T(h, 'completado') !== 'true' && T(h, 'fecha')).sort((x, y) => (String(x.fecha) < String(y.fecha) ? -1 : String(x.fecha) > String(y.fecha) ? 1 : String(x.id) < String(y.id) ? -1 : 1));
    const actual = (isArr(c.ventanas) ? (c.ventanas as Obj[]) : []).find(v => v.fase === T(r.j, 'fase'));
    const p = pendientes[0];
    return { id: r.id, puntaje: Number(pun[r.id]) || 0, dias: dia(hoy) - dia(fechaDe(r.j, 'faseDesde') ?? fechaDe(r.j, 'actualizada') ?? fechaDe(r.j, 'creada') ?? hoy) || 0, registro: r.j, calc: { avance: Number(c.avance) || 0, desv: Number(c.desv) || 0 }, fin: String(c.forecast || T(r.j, 'finEst') || T(r.j, 'finPlan') || '').slice(0, 10), atrasado: c.atrasado === true, prop: esPropuesta(r.lista, r.j),
      afase: actual?.unidades ? Number(actual.avance) : Math.round(Number(c.avance) || 0),
      hitos: { listos: hs.filter(h => T(h, 'completado') === 'true').length, total: hs.length, proximo: p ? { id: p.id, nombre: p.nombre ?? '', fecha: p.fecha } : null } };
  });
  return todas;
}

/** máximos de proyectos propios de cada líder */
const capPersonal = async (ctx: Ctx): Promise<Obj> => { const c = (await ctx.cfg()).capPers; return isObj(c) ? c : {}; };

export async function listaPortafolio(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const limite = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF)));
  const nada: Obj = { filas: [], cursor: null, total: 0, universo: { proyectos: 0, propuestas: 0, responsables: [] }, totales: { presupuesto: {}, gastado: {}, beneficio: {}, avance: 0, atrasados: 0, fin: {} } };
  if ((await ctx.rol()) === null) return nada;
  const clave = Object.hasOwn(ORDEN, s('orden')) ? s('orden') : 'id', dir = Number(f.dir) === -1 ? -1 : 1;
  const grupo = Object.hasOwn(GRUPOS, s('group')) ? s('group') as keyof typeof GRUPOS : '';
  const cur = typeof a.p_cursor === 'string' && a.p_cursor ? lee(a.p_cursor, !!grupo) : null;
  const indexada = referencia ? undefined : ctx.uow.backend.portafolioPagina?.bind(ctx.uow.backend);
  if (indexada) {
    const r = await indexada({ ...(await alcance(ctx)), veMontos: await ctx.veMontos(), area: s('area') === 'Todas' ? '' : s('area'), tipo: s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '',
      q: s('q'), fase: s('fase'), estado: s('estado'), rag: s('rag'), tini: s('tini'), prio: s('prio'), resp: s('resp'), hideDone: f.hideDone === true, inis: inisDe(f), cap: Math.max(1, Math.round(await ctx.cfgNum('capacidadMax'))), capPers: await capPersonal(ctx), orden: clave, dir, grupo, hoy: await ctx.hoy(), cursor: cur, limite, tolerancia: await tolerancias(ctx) });
    if (r) return respuesta(ctx, r, limite);
  }
  const todas = await filasCartera(ctx);
  // universo de la pantalla: filtro global de área; el selector de tipo solo acota la tabla
  const suya = esDe(inisDe(f));
  const universo = todas.filter(x => suya(x.id) && !(s('area') && s('area') !== 'Todas' && !(T(x.registro, 'area') ?? '').split(',').map(v => v.trim()).includes(s('area'))));
  const busca = terminos(s('q')), tipo = s('tipo');
  const hecho = (x: Fila) => estaHecha(x.prop, T(x.registro, 'estado') ?? '');
  const igual: [string, string][] = [['fase', 'fase'], ['estado', 'estado'], ['rag', 'rag'], ['tini', 'tipoIni'], ['prio', 'prioridad'], ['resp', 'lider']];
  const filtradas = universo.filter(x =>
    !(tipo === 'prj' && x.prop) && !(tipo === 'prop' && !x.prop) && igual.every(([k, campo]) => !s(k) || T(x.registro, campo) === s(k)) && !(f.hideDone === true && hecho(x)) &&
    (!busca.length || (hay => busca.every(t => hay.some(p => p.startsWith(t))))(palabras([x.id, ...['titulo', 'lider', 'sponsor', 'proveedor', 'desc'].map(k => T(x.registro, k) ?? '')].join(' ')))));
  const cat = (k: string, v: string | null) => CATALOGO[k as keyof typeof CATALOGO].indexOf(v ?? '');
  const par = (x: Fila): [Valor, string] => [ORDEN[clave](x, cat), x.id];
  // agrupada: primero el grupo, siempre ascendente, y dentro el orden pedido
  type Clave = [Valor, string, string?];
  const antes = (a: Clave, b: Clave): number => ((a[2] ?? '') < (b[2] ?? '') ? -1 : (a[2] ?? '') > (b[2] ?? '') ? 1 : comparar([a[0], a[1]], [b[0], b[1]], dir));
  const ordenadas = filtradas.map(x => ({ x, p: (grupo ? [...par(x), grupoDe(x.registro, grupo)] : par(x)) as Clave })).sort((a, b) => antes(a.p, b.p));
  const resto = cur ? ordenadas.filter(o => antes(o.p, cur) > 0) : ordenadas;
  const fin = (await ctx.veMontos()) ? finanzasDe(filtradas.filter(x => !x.prop && T(x.registro, 'estado') !== 'Cancelado').map(x => x.registro)) : {};
  const vistas = resto.slice(0, limite);
  const suma = (lista: Fila[], campo: string) => lista.reduce<Record<string, number>>((m, x) => {
    const v = num(x.registro, campo), mon = MONEDAS.includes(T(x.registro, 'moneda') ?? '') ? T(x.registro, 'moneda')! : 'CLP';
    if (v) m[mon] = (m[mon] ?? 0) + v;
    return m;
  }, {});
  return {
    filas: vistas.map(({ x }) => ({ id: x.id, registro: x.registro, calc: x.calc, hitos: x.hitos, afase: x.afase, ...(grupo ? { grupo: grupoDe(x.registro, grupo) } : {}) })),
    ...(grupo ? { grupos: cabeceras(filtradas, grupo, suma) } : {}),
    cursor: resto.length > vistas.length ? JSON.stringify(vistas[vistas.length - 1].p) : null,
    total: filtradas.length,
    universo: { proyectos: universo.filter(x => !x.prop).length, propuestas: universo.filter(x => x.prop).length,
      responsables: [...new Set(universo.map(x => T(x.registro, 'lider') ?? ''))].filter(Boolean).sort() },
    totales: {
      presupuesto: suma(filtradas, 'presupuesto'), gastado: suma(filtradas.filter(x => !x.prop), 'gastado'), beneficio: suma(filtradas, 'beneficio'),
      avance: promedio(filtradas.filter(x => !x.prop).map(x => x.calc.avance)), atrasados: filtradas.filter(x => !x.prop && x.atrasado).length, fin,
    },
  };
}

function cabeceras(filas: Fila[], grupo: keyof typeof GRUPOS, suma: (l: Fila[], campo: string) => Record<string, number>): Obj[] {
  const m = new Map<string, Fila[]>();
  for (const x of filas) { const k = grupoDe(x.registro, grupo), l = m.get(k); if (l) l.push(x); else m.set(k, [x]); }
  return [...m.keys()].sort().map(g => ({ g, n: m.get(g)!.length, presupuesto: suma(m.get(g)!, 'presupuesto'), avance: m.get(g)!.reduce((t, x) => t + num(x.registro, 'avance'), 0) / m.get(g)!.length }));
}

const promedio = (v: number[]): number => (v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length * 100) / 100 : 0);

/** La tolerancia de atraso rige por quien lidera, salvo que la organización la haya fijado (misma regla que ctx.umbral) */
export async function tolerancias(ctx: Ctx, k = 'tolDesv'): Promise<Tolerancia> {
  const org = await ctx.cfgNum(k), lideres: Record<string, number> = {};
  for (const p of await ctx.uow.perfiles()) {
    const nombre = p.nombre?.trim().toLowerCase();
    if (!nombre || Object.hasOwn(lideres, nombre)) continue;
    lideres[nombre] = await ctx.umbral({ lider: p.nombre }, k);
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
      return { id: x.id, registro: ve ? registro : sinMontos('APIH_Proyectos', registro, claves), calc: { avance: x.avance, desv: x.desv }, afase: x.afase, ...(r.grupos ? { grupo: x.grupo ?? '' } : {}),
        hitos: { listos: x.listos, total: x.total_hitos, proximo: x.prox_id === null ? null : { id: x.prox_id, nombre: x.prox_nombre, fecha: x.prox_fecha } } };
    }),
    cursor: r.filas.length > limite ? JSON.stringify(r.grupos ? [u.v, u.id, u.grupo ?? ''] : [u.v, u.id]) : null,
    total: r.total, universo: r.universo, totales: r.totales, ...(r.grupos ? { grupos: r.grupos } : {}),
  };
}

/* Tablero por fase: por cada fase, cuántas iniciativas, su avance de fase promedio y las primeras (por código). Stand By no aparece en el tablero. */
const COLUMNA_DEF = 50, COLUMNA_MAX = 500;

export async function listaTablero(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  if ((await ctx.rol()) === null) return { filas: [], cursor: null, total: 0, propuestas: 0, columnas: {} };
  const pedidos: Obj = isObj(f.limites) ? f.limites : {};
  const limites = CATALOGO.fase.map(fase => Math.min(COLUMNA_MAX, Math.max(1, Math.trunc(Number(pedidos[fase]) || COLUMNA_DEF))));
  const area = s('area') === 'Todas' ? '' : s('area'), tipo = s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '';
  const indexada = referencia ? undefined : ctx.uow.backend.tableroPagina?.bind(ctx.uow.backend);
  if (indexada) {
    const r = await indexada({ ...(await alcance(ctx)), area, tipo, q: s('q'), resp: s('resp'), hideDone: f.hideDone === true, inis: inisDe(f), limites });
    if (r) {
      const ve = await ctx.veMontos(), claves = (await ctx.uow.meta()).claves_monto;
      return armarTablero(r.grupos, r.filas.map(x => {
        let registro: Obj = {}; try { registro = JSON.parse(x.datos.slice(3)); } catch { /* fila ilegible */ }
        return { id: x.id, registro: ve ? registro : sinMontos('APIH_Proyectos', registro, claves) };
      }));
    }
  }
  const busca = terminos(s('q')), suya = esDe(inisDe(f));
  const filtradas = (await filasCartera(ctx)).filter(x => suya(x.id)).filter(x => {
    const t = (k: string) => T(x.registro, k) ?? '';
    return t('estado') !== 'Stand By' && !(area && !t('area').split(',').map(v => v.trim()).includes(area)) && !(tipo === 'prj' && x.prop) && !(tipo === 'prop' && !x.prop) &&
      !(s('resp') && t('lider') !== s('resp')) && !(f.hideDone === true && estaHecha(x.prop, t('estado'))) &&
      (!busca.length || (hay => busca.every(b => hay.some(p => p.startsWith(b))))(palabras([x.id, ...['titulo', 'lider', 'sponsor', 'proveedor', 'desc'].map(t)].join(' '))));
  }).sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const grupos: GrupoTablero[] = [], filas: Obj[] = [];
  CATALOGO.fase.forEach((fase, n) => {
    const col = filtradas.filter(x => T(x.registro, 'fase') === fase);
    if (!col.length) return;
    grupos.push({ fase_n: n, total: col.length, propuestas: col.filter(x => x.prop).length, afase: col.reduce((t, x) => t + x.afase, 0) / col.length });
    filas.push(...col.slice(0, limites[n]).map(x => ({ id: x.id, registro: x.registro })));
  });
  const fuera = filtradas.filter(x => !CATALOGO.fase.includes(T(x.registro, 'fase') ?? ''));
  if (fuera.length) grupos.push({ fase_n: -1, total: fuera.length, propuestas: fuera.filter(x => x.prop).length, afase: 0 });
  return armarTablero(grupos, filas);
}

/** La misma forma de respuesta para la referencia y la lectura indexada. `filas` junta las tarjetas de todas las columnas. */
function armarTablero(grupos: GrupoTablero[], filas: Obj[]): Obj {
  const columnas: Obj = {};
  for (const g of grupos) if (g.fase_n >= 0) columnas[CATALOGO.fase[g.fase_n]] = { total: g.total, propuestas: g.propuestas, afase: Math.round(g.afase) };
  return { filas, cursor: null, total: grupos.reduce((t, g) => t + g.total, 0), propuestas: grupos.reduce((t, g) => t + g.propuestas, 0), columnas };
}

/* Cronograma (Gantt y Fases): iniciativas con inicio y fin, sin canceladas ni Stand By, por grupo (área o fase) e inicio. */
export async function listaCronograma(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const limite = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF)));
  if ((await ctx.rol()) === null) return { filas: [], cursor: null, total: 0 };
  const area = s('area') === 'Todas' ? '' : s('area'), tipo = s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '';
  const grupo = s('group') === 'area' || s('group') === 'fase' ? s('group') : '';
  let cur: [string | number, string, string] | null = null;
  try { const c = JSON.parse(typeof a.p_cursor === 'string' && a.p_cursor ? a.p_cursor : 'null'); if (isArr(c) && c.length === 3) cur = [c[0] as string | number, String(c[1]), String(c[2])]; } catch { cur = null; }
  // fases que admite el filtro, según la metodología: «en ejecución» (sin Cierre) o las de propuestas; null = cualquiera
  const enFases = s('fases') === 'act' ? await fasesActivas(ctx) : s('fases') === 'pipe' ? await ctx.fases(true) : null;
  const indexada = referencia ? undefined : ctx.uow.backend.cronogramaPagina?.bind(ctx.uow.backend);
  if (indexada) {
    const r = await indexada({ ...(await alcance(ctx)), area, tipo, q: s('q'), fases: s('fases'), enFases, grupo, inis: inisDe(f), cursor: cur, limite });
    if (r) {
      const ve = await ctx.veMontos(), claves = (await ctx.uow.meta()).claves_monto, vistas = r.filas.slice(0, limite), u = vistas[vistas.length - 1];
      return {
        filas: vistas.map(x => {
          let registro: Obj = {}; try { registro = JSON.parse(x.datos.slice(3)); } catch { /* fila ilegible */ }
          return { id: x.id, registro: ve ? registro : sinMontos('APIH_Proyectos', registro, claves) };
        }),
        cursor: r.filas.length > limite ? JSON.stringify([u.grupo, u.inicio, u.id]) : null, total: r.total,
      };
    }
  }
  const busca = terminos(s('q')), fases = s('fases'), suya = esDe(inisDe(f));
  const marcadas = (await filasCartera(ctx)).filter(x => suya(x.id)).filter(x => {
    const t = (k: string) => T(x.registro, k) ?? '', hecho = estaHecha(x.prop, t('estado'));
    return t('estado') !== 'Stand By' && t('estado') !== 'Cancelado' && t('inicioPlan') !== '' && t('finPlan') !== '' &&
      !(area && !t('area').split(',').map(v => v.trim()).includes(area)) && !(tipo === 'prj' && x.prop) && !(tipo === 'prop' && !x.prop) &&
      !(enFases && !enFases.includes(t('fase'))) && !(fases === 'act' && hecho) && !(fases === 'live' && hecho) &&
      (!busca.length || (hay => busca.every(b => hay.some(p => p.startsWith(b))))(palabras([x.id, ...['titulo', 'lider', 'sponsor', 'proveedor', 'desc'].map(t)].join(' '))));
  });
  type Clave = [string | number, string, string];
  const clave = (x: Fila): Clave => [grupo === 'area' ? (T(x.registro, 'area') ?? '').slice(0, 400) : grupo === 'fase' ? CATALOGO.fase.indexOf(T(x.registro, 'fase') ?? '') : '', (T(x.registro, 'inicioPlan') ?? '').slice(0, 40), x.id];
  const orden = (a: Clave, b: Clave): number =>
    (typeof a[0] === 'number' ? a[0] - Number(b[0]) : a[0].localeCompare(String(b[0]), 'es', { sensitivity: 'accent' })) || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
  const todas = marcadas.map(x => ({ x, k: clave(x) })).sort((a, b) => orden(a.k, b.k));
  const resto = cur ? todas.filter(o => orden(o.k, cur) > 0) : todas, vistas = resto.slice(0, limite);
  return { filas: vistas.map(({ x }) => ({ id: x.id, registro: x.registro })), cursor: resto.length > vistas.length ? JSON.stringify(vistas[vistas.length - 1].k) : null, total: todas.length };
}

/* Roadmap: entregas por trimestre (fin proyectado) en una ventana de cuatro; los totales por carril y por trimestre son de todo lo filtrado. */
export async function listaRoadmap(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const limite = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF)));
  const nada: Obj = { filas: [], cursor: null, total: 0, carriles: [], entregas: [0, 0, 0, 0], antes: 0, despues: 0 };
  const m = /^(\d{4})-(01|04|07|10)-01$/.exec(s('desde'));
  if ((await ctx.rol()) === null || !m) return nada;
  const cortes = [0, 1, 2, 3, 4].map(k => { const mes = Number(m[2]) - 1 + 3 * k; return `${Number(m[1]) + Math.floor(mes / 12)}-${String(mes % 12 + 1).padStart(2, '0')}-01`; });
  const area = s('area') === 'Todas' ? '' : s('area'), tipo = s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '';
  const carril = ['area', 'lider', 'fase'].includes(s('lane')) ? s('lane') : '', hideDone = f.hideDone === true;
  let cur: [string, string, string] | null = null;
  try { const c = JSON.parse(typeof a.p_cursor === 'string' && a.p_cursor ? a.p_cursor : 'null'); if (isArr(c) && c.length === 3) cur = [String(c[0]), String(c[1]), String(c[2])]; } catch { cur = null; }
  const ve = await ctx.veMontos(), indexada = referencia ? undefined : ctx.uow.backend.roadmapPagina?.bind(ctx.uow.backend);
  if (indexada) {
    const r = await indexada({ ...(await alcance(ctx)), area, tipo, q: s('q'), hideDone, inis: inisDe(f), carril, cortes, hoy: await ctx.hoy(), veMontos: ve, cursor: cur, limite });
    if (r) {
      const claves = (await ctx.uow.meta()).claves_monto, vistas = r.filas.slice(0, limite), u = vistas[vistas.length - 1];
      return {
        filas: vistas.map(x => {
          let registro: Obj = {}; try { registro = JSON.parse(x.datos.slice(3)); } catch { /* fila ilegible */ }
          return { id: x.id, registro: ve ? registro : sinMontos('APIH_Proyectos', registro, claves) };
        }),
        cursor: r.filas.length > limite ? JSON.stringify([u.carril, u.fin, u.id]) : null, total: r.total,
        carriles: r.carriles.sort((a, b) => (a.carril < b.carril ? -1 : 1)), entregas: r.entregas, antes: r.antes, despues: r.despues,
      };
    }
  }
  const busca = terminos(s('q')), suya = esDe(inisDe(f));
  const todas = (await filasCartera(ctx)).filter(x => suya(x.id)).filter(x => {
    const t = (k: string) => T(x.registro, k) ?? '';
    return t('estado') !== 'Stand By' && t('estado') !== 'Cancelado' && !(area && !t('area').split(',').map(v => v.trim()).includes(area)) &&
      !(tipo === 'prj' && x.prop) && !(tipo === 'prop' && !x.prop) && !(hideDone && estaHecha(x.prop, t('estado'))) &&
      (!busca.length || (hay => busca.every(b => hay.some(p => p.startsWith(b))))(palabras([x.id, ...['titulo', 'lider', 'sponsor', 'proveedor', 'desc'].map(t)].join(' '))));
  });
  type Clave = [string, string, string];
  const clave = (x: Fila): Clave => [carril ? (T(x.registro, carril) ?? '').slice(0, carril === 'lider' ? 200 : carril === 'fase' ? 100 : 400) : '', x.fin, x.id];
  const orden = (a: Clave, b: Clave): number => { for (let k = 0; k < 3; k++) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1; return 0; };
  const carriles = new Map<string, { carril: string; n: number; presupuesto: Record<string, number> }>(), entregas = [0, 0, 0, 0];
  let antes = 0, despues = 0;
  for (const x of todas) {
    const [l, fin] = clave(x), g = carriles.get(l) ?? { carril: l, n: 0, presupuesto: {} as Record<string, number> };
    g.n++;
    const v = ve ? num(x.registro, 'presupuesto') : 0, mon = MONEDAS.includes(T(x.registro, 'moneda') ?? '') ? T(x.registro, 'moneda')! : 'CLP';
    if (v) g.presupuesto[mon] = (g.presupuesto[mon] ?? 0) + v;
    carriles.set(l, g);
    if (!fin) continue;
    if (fin < cortes[0]) antes++; else if (fin >= cortes[4]) despues++; else entregas[cortes.filter(c => c <= fin).length - 1]++;
  }
  const dentro = todas.filter(x => x.fin >= cortes[0] && x.fin < cortes[4]).map(x => ({ x, k: clave(x) })).sort((a, b) => orden(a.k, b.k));
  const resto = cur ? dentro.filter(o => orden(o.k, cur) > 0) : dentro, vistas = resto.slice(0, limite);
  return { filas: vistas.map(({ x }) => ({ id: x.id, registro: x.registro })), cursor: resto.length > vistas.length ? JSON.stringify(vistas[vistas.length - 1].k) : null, total: dentro.length,
    carriles: [...carriles.values()].sort((a, b) => (a.carril < b.carril ? -1 : 1)), entregas, antes, despues };
}

/** apih_finanzas: indicadores de un conjunto que la pantalla ya tiene (propuestas, presentaciones). Excluye canceladas; respeta visibilidad y montos */
async function finanzas(ctx: Ctx, a: Obj): Promise<Obj> {
  if ((await ctx.rol()) === null) return {};
  const ids = new Set(Array.isArray(a.p_ids) ? a.p_ids.map(String) : []);
  return finanzasConjunto((await filasCartera(ctx)).filter(x => ids.has(x.id)).map(x => ({ id: x.id, ...x.registro })), String(a.p_grupo ?? ''), await ctx.veMontos());
}

export const listasPortafolio = {
  apih_finanzas: cmdLectura(finanzas), apih_lista_roadmap: cmdLectura(listaRoadmap), apih_lista_cronograma: cmdLectura(listaCronograma), apih_lista_portafolio: cmdLectura(listaPortafolio), apih_lista_tablero: cmdLectura(listaTablero) };
