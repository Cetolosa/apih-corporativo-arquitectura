/* Lecturas por pantalla (docs/contrato-lectura.md): devuelven solo la página pedida y los totales, no la lista completa.
 * Azure SQL la resuelve con tablas indexadas (V010); el almacén en memoria calcula sobre las filas y sirve de referencia. */
import { ApihError, isArr, T, err, isObj, type Obj } from '../lib/j.js';
import { add } from '../lib/fecha.js';
import { Ctx, restringido, objOf, jd } from '../domain/ctx.js';
import type { ConsultaHitos, ConsultaRiesgos, GrupoRiesgos, PaginaHitos, PaginaRiesgos } from '../store/types.js';
import { vis } from '../domain/lectura.js';
import { palabras, terminos, TOPE_BUSQUEDA } from '../domain/palabras.js';
import { textoSinMontos } from '../domain/montos.js';
import { estadoHito, nivelRiesgo } from './calculos.js';
import { cmdLectura } from './tipos.js';

export const LIMITE_DEF = 100, LIMITE_MAX = 200, LIMITE_BIT = 60;
const TIPOS_BIT = ['Cambio', 'Actualización', 'Riesgo', 'Comentario', 'Decisión'];

/** Con un almacén indexado la página se resuelve en la base; `referencia` fuerza el cálculo sobre las filas (para compararlos) */
export async function listaHitos(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const lim = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF)));
  const hoy = await ctx.hoy();
  const indexada = referencia ? undefined : ctx.uow.backend.hitosPagina?.bind(ctx.uow.backend);
  if (indexada) return respuesta(ctx, await indexada({ ...(await alcance(ctx)), area: s('area') === 'Todas' ? '' : s('area'), tipo: s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '',
    persona: s('persona'), q: s('q').toLowerCase(), cat: s('cat') === '—' ? '' : s('cat'), sinCat: s('cat') === '—', est: s('est'), ini: s('ini'), resp: s('resp'), cursor: typeof a.p_cursor === 'string' ? a.p_cursor : '', limite: lim, hoy }), lim, hoy, s('q'));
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
  const busca = terminos(s('q')), cat = s('cat'), est = s('est'), iniF = s('ini'), resp = s('resp');
  const filtradas = universo.filter(x =>
    (!cat || (T(x.h, 'cat') ?? '') === (cat === '—' ? '' : cat)) &&
    (!busca.length || (hay => busca.every(t => hay.some(p => p.startsWith(t))))(palabras(`${T(x.h, 'nombre') ?? ''} ${inis[x.ini] ? T(inis[x.ini], 'titulo') ?? '' : ''}`))) &&
    (!iniF || x.ini === iniF) && (!resp || T(x.h, 'resp') === resp) &&
    (!est || (est === 'done' ? x.e.k === 'done' || x.e.k === 'late' : x.e.k === est)))
    .sort((x, y) => (x.clave < y.clave ? -1 : x.clave > y.clave ? 1 : 0));
  // cursor = clave del último entregado: no salta ni repite filas si se agregan hitos entre páginas
  const desde = typeof a.p_cursor === 'string' && a.p_cursor ? filtradas.filter(x => x.clave > a.p_cursor) : filtradas;
  const pagina = desde.slice(0, lim);
  return {
    filas: pagina.map(x => ({ id: x.id, ini: x.ini, iniTitulo: x.titulo, nombre: x.h.nombre ?? '', cat: x.h.cat ?? '', fase: x.h.fase ?? '', fecha: x.h.fecha ?? null, fechaReal: x.h.fechaReal ?? null, resp: x.h.resp ?? '', completado: T(x.h, 'completado') === 'true', estado: x.e })),
    cursor: desde.length > pagina.length ? pagina[pagina.length - 1].clave : null,
    ...totalBit(filtradas.length, s('q')), totales, semanas,
  };
}

/** Qué iniciativas ve la persona, como parámetros de la consulta (la misma regla que Ctx.veArea) */
export async function alcance(ctx: Ctx): Promise<{ alcance: ConsultaHitos['alcance'] }> {
  const p = await ctx.perfil();
  if (!p) return { alcance: { todo: false, proyectos: null, areas: [] } };
  if (p.rol !== 'admin' && restringido(p)) return { alcance: { todo: false, proyectos: p.proyectos, areas: [] } };
  return { alcance: { todo: p.rol === 'admin' || p.app_rol === 'Responsable' || p.ve_todo, proyectos: null, areas: p.areas } };
}
async function respuesta(ctx: Ctx, r: PaginaHitos, lim: number, hoy: string, q: string): Promise<Obj> {
  if ((await ctx.rol()) === null) return { filas: [], cursor: null, total: 0, totales: { over: 0, soon: 0, ok: 0, done: 0 }, semanas: Array.from({ length: 10 }, (_, k) => ({ desde: add(hoy, k * 7)!, n: 0 })) };
  const vistas = r.filas.slice(0, lim);
  return {
    filas: vistas.map(x => { const h = { fecha: x.fecha || null, fechaReal: x.fechaReal || null, completado: x.completado };
      return { id: x.id, ini: x.ini, iniTitulo: x.iniTitulo ?? '—', nombre: x.nombre, cat: x.cat, fase: x.fase, fecha: h.fecha, fechaReal: h.fechaReal, resp: x.resp, completado: x.completado, estado: estadoHito(h, hoy) }; }),
    cursor: r.filas.length > lim ? vistas[vistas.length - 1].clave : null,
    ...totalBit(r.total, q), totales: r.totales, semanas: r.semanas.map((n, k) => ({ desde: add(hoy, k * 7)!, n })),
  };
}

const totalBit = (n: number, q: string): Obj => (terminos(q).length && n > TOPE_BUSQUEDA ? { total: TOPE_BUSQUEDA, totalMinimo: true } : { total: n });

/** Filtro por persona: la pantalla envía las iniciativas en que participa (ella las tiene a la vista) y aquí solo se acota la consulta. */
const INIS_MAX = 5000;
export function inisDe(f: Obj): string[] | null {
  if (!isArr(f.inis)) return null;
  if (f.inis.length > INIS_MAX || !f.inis.every(x => typeof x === 'string' && x.length <= 100)) throw new ApihError('filtro de iniciativas no válido', '22023');
  return f.inis as string[];
}
export const esDe = (inis: string[] | null): ((id: string) => boolean) => { if (!inis) return () => true; const set = new Set(inis); return id => set.has(id); };

/** Bitácora: de lo más nuevo a lo más antiguo, por página */
export async function listaBitacora(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  if (s('persona')) err('la bitácora todavía no filtra por persona en el servidor', 'p_filtros');
  const lim = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_BIT) || LIMITE_BIT)));
  const tipos = Array.isArray(f.tipos) ? f.tipos.map(String) : TIPOS_BIT;
  const area = s('area') === 'Todas' ? '' : s('area'), ini = s('ini'), tema = s('tema'), q = s('q').toLowerCase(), cursor = typeof a.p_cursor === 'string' ? a.p_cursor : '';
  if ((await ctx.rol()) === null) return { filas: [], cursor: null, total: 0, temas: [] };
  const indexada = referencia ? undefined : ctx.uow.backend.bitacoraPagina?.bind(ctx.uow.backend);
  if (indexada) {
    const ve = await ctx.veMontos(), r = await indexada({ ...(await alcance(ctx)), veMontos: ve, tipos, ini, tema, q, area, inis: inisDe(f), cursor, limite: lim });
    const filas = r.filas.slice(0, lim);
    return { filas: filas.map(({ clave: _, texto, ini: i, ...x }) => ({ ...x, ini: i || null, texto: ve ? texto : textoSinMontos(texto) })), cursor: r.filas.length > lim ? filas[filas.length - 1].clave : null, ...totalBit(r.total, q), temas: r.temas };
  }
  const inis: Record<string, Obj> = {};
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) inis[r.id] = r.j;
  const busca = terminos(q), suya = esDe(inisDe(f));
  const universo = (await vis(ctx, 'APIH_Bitacora')).map(r => ({ id: r.id, b: r.j, ini: T(r.j, 'ini') ?? '', clave: `${T(r.j, 'ts') ?? ''}|${r.id}` }));
  const temas = [...new Set(universo.map(x => T(x.b, 'tema') ?? '').filter(Boolean))].sort();
  const filtradas = universo.filter(x => (!x.ini || suya(x.ini)) && tipos.includes(T(x.b, 'tipo') ?? '') &&
    (!area || !inis[x.ini] || (T(inis[x.ini], 'area') ?? '').split(',').map(v => v.trim()).includes(area)) &&
    (!ini || (ini === '__gen' ? !x.ini : x.ini === ini)) && (!tema || T(x.b, 'tema') === tema) &&
    (!busca.length || (hay => busca.every(t => hay.some(p => p.startsWith(t))))(palabras([T(x.b, 'texto'), T(x.b, 'autor'), T(x.b, 'tema'), inis[x.ini] ? T(inis[x.ini], 'titulo') : ''].join(' ')))))
    .sort((x, y) => (x.clave < y.clave ? 1 : x.clave > y.clave ? -1 : 0));
  const desde = cursor ? filtradas.filter(x => x.clave < cursor) : filtradas, pag = desde.slice(0, lim);
  return {
    filas: pag.map(x => ({ id: x.id, ini: x.ini || null, tipo: x.b.tipo ?? '', tema: x.b.tema ?? '', autor: x.b.autor ?? '', ts: x.b.ts ?? '', texto: x.b.texto ?? '', meta: x.b.meta ?? null, inPres: x.b.inPres !== false })),
    cursor: desde.length > pag.length ? pag[pag.length - 1].clave : null, ...totalBit(filtradas.length, q), temas,
  };
}

/** Umbral crítico de la organización y los propios de quienes lideran (misma regla que Ctx.umbral, sin consultar una vez por persona) */
export async function umbrales(ctx: Ctx): Promise<{ umbral: number; propios: { lider: string; u: number }[] }> {
  const umbral = await ctx.cfgNum('umbralCritico'), fijo = T(objOf((await ctx.cfg()).fijos), 'umbralCritico') ?? '';
  if (!['', '0', 'false'].includes(fijo)) return { umbral, propios: [] };
  const cfg = new Map((await ctx.uow.rows('APIH_Config')).map(r => [r.id, jd(r)]));
  const propios = new Map<string, number>(), vistos = new Set<string>();
  for (const p of await ctx.uow.perfiles()) {
    const lider = (p.nombre ?? '').trim().toLowerCase();
    if (!lider || vistos.has(lider)) continue;
    vistos.add(lider);
    const c = cfg.get('cfgU:' + p.email), v = c ? objOf(objOf(c.v).cfg).umbralCritico : undefined;
    if (typeof v === 'number' && v !== umbral) propios.set(lider, v);
  }
  return { umbral, propios: [...propios].map(([lider, u]) => ({ lider, u })) };
}

const NIVELES = ['Crítico', 'Alto', 'Medio', 'Bajo'];
const nivelDe = (e: number, u: number): string => nivelRiesgo(e, u).n as string;

/** Totales, matriz, categorías y total de la tabla, desde los grupos */
function contarRiesgos(grupos: GrupoRiesgos[], f: ConsultaRiesgos) {
  const totales = { abiertos: 0, cerrados: 0, criticos: 0, altos: 0, medios: 0, bajos: 0, exposicion: 0, mitigacion: 0 };
  const matriz = new Map<string, number>(), cats = new Map<string, number>();
  let total = 0;
  for (const g of grupos) {
    const e = g.prob * g.imp, nivel = nivelDe(e, g.u), cerrado = g.estado === 'Cerrado';
    if (!(f.abiertos && cerrado) && (!f.estado || g.estado === f.estado) && (!f.cat || g.cat === f.cat) && (!f.nivel || nivel === f.nivel) && (!(f.prob || f.imp) || (g.prob === f.prob && g.imp === f.imp))) total += g.n;
    if (cerrado) { totales.cerrados += g.n; continue; }
    totales.abiertos += g.n; totales.exposicion += e * g.n;
    if (g.estado === 'En mitigación') totales.mitigacion += g.n;
    totales[(['criticos', 'altos', 'medios', 'bajos'] as const)[NIVELES.indexOf(nivel)]] += g.n;
    matriz.set(`${g.prob},${g.imp}`, (matriz.get(`${g.prob},${g.imp}`) ?? 0) + g.n);
    if (g.cat) cats.set(g.cat, (cats.get(g.cat) ?? 0) + g.n);
  }
  return {
    total, totales,
    matriz: [...matriz].filter(([, n]) => n).map(([k, n]) => { const [prob, imp] = k.split(',').map(Number); return { prob, imp, n }; }).sort((a, b) => a.prob - b.prob || a.imp - b.imp),
    porCategoria: [...cats].filter(([, n]) => n).map(([cat, n]) => ({ cat, n })).sort((a, b) => (a.cat < b.cat ? -1 : 1)),
  };
}

/** Riesgos: de mayor a menor exposición, por página, con la matriz y los totales */
export async function listaRiesgos(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const c: ConsultaRiesgos = {
    alcance: (await alcance(ctx)).alcance, area: s('area') === 'Todas' ? '' : s('area'), tipo: s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '',
    persona: s('persona'), q: s('q'), ini: s('ini'), estado: s('estado'), cat: s('cat'), dueno: s('dueno'), nivel: s('nivel'), prob: Math.trunc(Number(f.prob) || 0), imp: Math.trunc(Number(f.imp) || 0),
    abiertos: f.ocultarCerrados !== false, ...(await umbrales(ctx)), cursor: typeof a.p_cursor === 'string' ? a.p_cursor : '',
    limite: Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF))),
  };
  const nada = (await ctx.rol()) === null;
  const indexada = referencia || nada ? undefined : ctx.uow.backend.riesgosPagina?.bind(ctx.uow.backend);
  const r = nada ? { filas: [], grupos: [], total: null, porIni: [], duenos: [] } : indexada ? await indexada(c) : await riesgosDeReferencia(ctx, c);
  const { total, ...cuentas } = contarRiesgos(r.grupos, c);
  const n = r.total ?? total, vistas = r.filas.slice(0, c.limite);
  return {
    filas: vistas.map(({ clave: _, u, iniTitulo, ...x }) => ({ ...x, iniTitulo: iniTitulo ?? null, expo: x.prob * x.imp, nivel: nivelDe(x.prob * x.imp, u), critico: x.estado !== 'Cerrado' && x.prob * x.imp >= u })),
    cursor: r.filas.length > c.limite ? vistas[vistas.length - 1].clave : null,
    ...(terminos(c.q).length && n > TOPE_BUSQUEDA ? { total: TOPE_BUSQUEDA, totalMinimo: true } : { total: n }),
    ...cuentas, porIniciativa: r.porIni, duenos: r.duenos,
  };
}

/** El mismo resultado calculado sobre las filas: almacén en memoria y comparación */
async function riesgosDeReferencia(ctx: Ctx, c: ConsultaRiesgos): Promise<PaginaRiesgos> {
  const inis: Record<string, Obj> = {};
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) inis[r.id] = { ...r.j, esProp: r.lista === 'APIH_Propuestas' || T(r.j, 'tipo') === 'Propuesta' };
  const todos = await vis(ctx, 'APIH_Riesgos'), universo: PaginaRiesgos['filas'] = [];
  for (const r of todos) {
    const x = r.j, ini = T(x, 'ini') ?? '', i = inis[ini], dueno = T(x, 'dueno') ?? '';
    if (i && (T(i, 'estado') === 'Stand By' || (c.area && !(T(i, 'area') ?? '').split(',').map(v => v.trim()).includes(c.area)) || (c.tipo && (c.tipo === 'prop') !== i.esProp))) continue;
    if (c.persona && (dueno || (i ? T(i, 'lider') : '') || '') !== c.persona) continue;
    const prob = Number(T(x, 'prob')) || 0, imp = Number(T(x, 'imp')) || 0;
    universo.push({ id: r.id, ini, iniTitulo: i ? T(i, 'titulo') : null, desc: T(x, 'desc') ?? '', cat: T(x, 'cat') ?? '', prob, imp, u: i ? await ctx.umbral(i, 'umbralCritico') : c.umbral,
      mit: T(x, 'mit') ?? '', dueno, estado: T(x, 'estado') ?? '', clave: `${200000 - prob * imp}|${r.id}` });
  }
  const busca = terminos(c.q);
  const tabla = universo.filter(x => !(c.abiertos && x.estado === 'Cerrado') && (!c.ini || x.ini === c.ini) && (!c.estado || x.estado === c.estado) && (!c.cat || x.cat === c.cat) && (!c.dueno || x.dueno === c.dueno) &&
    (!c.nivel || nivelDe(x.prob * x.imp, x.u) === c.nivel) && (!(c.prob || c.imp) || (x.prob === c.prob && x.imp === c.imp)) &&
    (!busca.length || (hay => busca.every(t => hay.some(p => p.startsWith(t))))(palabras([x.desc, x.id, x.dueno, x.iniTitulo ?? ''].join(' ')))))
    .sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
  const porIni = new Map<string, number>();
  for (const x of universo) if (x.estado !== 'Cerrado' && x.ini) porIni.set(x.ini, (porIni.get(x.ini) ?? 0) + x.prob * x.imp);
  return {
    filas: (c.cursor ? tabla.filter(x => x.clave > c.cursor) : tabla).slice(0, c.limite + 1), total: tabla.length,
    grupos: universo.map(x => ({ estado: x.estado, cat: x.cat, prob: x.prob, imp: x.imp, u: x.u, n: 1 })),
    porIni: [...porIni].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 6).map(([ini, v]) => ({ ini, titulo: inis[ini] ? T(inis[ini], 'titulo') : null, v })),
    duenos: [...new Set(todos.map(r => T(r.j, 'dueno') ?? '').filter(Boolean))].sort(),
  };
}

/** Buscador de iniciativas para los filtros: por código. El total se cuenta hasta 10.000. */
export async function listaIniciativas(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const limite = Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? 20) || 20)));
  const c = { ...(await alcance(ctx)), area: s('area') === 'Todas' ? '' : s('area'), tipo: s('tipo') === 'prj' || s('tipo') === 'prop' ? s('tipo') : '', persona: s('persona'), q: s('q'), sb: f.sb === true,
    cursor: typeof a.p_cursor === 'string' ? a.p_cursor : '', limite };
  if ((await ctx.rol()) === null) return { filas: [], cursor: null, total: 0 };
  const indexada = referencia ? undefined : ctx.uow.backend.iniciativasPagina?.bind(ctx.uow.backend);
  let filas: { id: string; titulo: string | null; prop: boolean }[], total: number;
  if (indexada) ({ filas, total } = await indexada(c));
  else {
    const busca = terminos(c.q), todas = (await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')).filter(r => {
      const prop = r.lista === 'APIH_Propuestas' || T(r.j, 'tipo') === 'Propuesta', hay = palabras(`${r.id} ${T(r.j, 'titulo') ?? ''}`);
      return (c.sb || T(r.j, 'estado') !== 'Stand By') && !(c.area && !(T(r.j, 'area') ?? '').split(',').map(x => x.trim()).includes(c.area)) && !(c.tipo && (c.tipo === 'prop') !== prop)
        && !(c.persona && T(r.j, 'lider') !== c.persona) && busca.every(t => hay.some(p => p.startsWith(t)));
    }).sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    total = todas.length;
    filas = todas.filter(r => r.id > c.cursor).slice(0, limite + 1).map(r => ({ id: r.id, titulo: T(r.j, 'titulo'), prop: r.lista === 'APIH_Propuestas' || T(r.j, 'tipo') === 'Propuesta' }));
  }
  const vistas = filas.slice(0, limite);
  return { filas: vistas, cursor: filas.length > limite ? vistas[vistas.length - 1].id : null, ...totalBit(total, c.q) };
}

export const listas = { apih_lista_iniciativas: cmdLectura(listaIniciativas), apih_lista_riesgos: cmdLectura(listaRiesgos), apih_lista_hitos: cmdLectura(listaHitos), apih_lista_bitacora: cmdLectura(listaBitacora) };
