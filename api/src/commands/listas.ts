/* Lecturas por pantalla (docs/contrato-lectura.md): devuelven solo la página pedida y los totales, no la lista completa.
 * Azure SQL la resuelve con tablas indexadas (V010); el almacén en memoria calcula sobre las filas y sirve de referencia. */
import { T, err, isObj, type Obj } from '../lib/j.js';
import { add } from '../lib/fecha.js';
import { Ctx, restringido } from '../domain/ctx.js';
import type { ConsultaHitos, PaginaHitos } from '../store/types.js';
import { vis } from '../domain/lectura.js';
import { palabras, terminos, TOPE_BUSQUEDA } from '../domain/palabras.js';
import { textoSinMontos } from '../domain/montos.js';
import { estadoHito } from './calculos.js';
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
    persona: s('persona'), q: s('q').toLowerCase(), cat: s('cat') === '—' ? '' : s('cat'), sinCat: s('cat') === '—', est: s('est'), ini: s('ini'), resp: s('resp'), cursor: typeof a.p_cursor === 'string' ? a.p_cursor : '', limite: lim, hoy }), lim, hoy);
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

/** Qué iniciativas ve la persona, como parámetros de la consulta (la misma regla que Ctx.veArea) */
async function alcance(ctx: Ctx): Promise<{ alcance: ConsultaHitos['alcance'] }> {
  const p = await ctx.perfil();
  if (!p) return { alcance: { todo: false, proyectos: null, areas: [] } };
  if (p.rol !== 'admin' && restringido(p)) return { alcance: { todo: false, proyectos: p.proyectos, areas: [] } };
  return { alcance: { todo: p.rol === 'admin' || p.app_rol === 'Responsable' || p.ve_todo, proyectos: null, areas: p.areas } };
}
async function respuesta(ctx: Ctx, r: PaginaHitos, lim: number, hoy: string): Promise<Obj> {
  if ((await ctx.rol()) === null) return { filas: [], cursor: null, total: 0, totales: { over: 0, soon: 0, ok: 0, done: 0 }, semanas: Array.from({ length: 10 }, (_, k) => ({ desde: add(hoy, k * 7)!, n: 0 })) };
  const vistas = r.filas.slice(0, lim);
  return {
    filas: vistas.map(x => { const h = { fecha: x.fecha || null, fechaReal: x.fechaReal || null, completado: x.completado };
      return { id: x.id, ini: x.ini, iniTitulo: x.iniTitulo ?? '—', nombre: x.nombre, cat: x.cat, fase: x.fase, fecha: h.fecha, fechaReal: h.fechaReal, resp: x.resp, completado: x.completado, estado: estadoHito(h, hoy) }; }),
    cursor: r.filas.length > lim ? vistas[vistas.length - 1].clave : null,
    total: r.total, totales: r.totales, semanas: r.semanas.map((n, k) => ({ desde: add(hoy, k * 7)!, n })),
  };
}

const totalBit = (n: number, q: string): Obj => (terminos(q).length && n > TOPE_BUSQUEDA ? { total: TOPE_BUSQUEDA, totalMinimo: true } : { total: n });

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
    const ve = await ctx.veMontos(), r = await indexada({ ...(await alcance(ctx)), veMontos: ve, tipos, ini, tema, q, area, cursor, limite: lim });
    const filas = r.filas.slice(0, lim);
    return { filas: filas.map(({ clave: _, texto, ini: i, ...x }) => ({ ...x, ini: i || null, texto: ve ? texto : textoSinMontos(texto) })), cursor: r.filas.length > lim ? filas[filas.length - 1].clave : null, ...totalBit(r.total, q), temas: r.temas };
  }
  const inis: Record<string, Obj> = {};
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) inis[r.id] = r.j;
  const busca = terminos(q);
  const universo = (await vis(ctx, 'APIH_Bitacora')).map(r => ({ id: r.id, b: r.j, ini: T(r.j, 'ini') ?? '', clave: `${T(r.j, 'ts') ?? ''}|${r.id}` }));
  const temas = [...new Set(universo.map(x => T(x.b, 'tema') ?? '').filter(Boolean))].sort();
  const filtradas = universo.filter(x => tipos.includes(T(x.b, 'tipo') ?? '') &&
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

export const listas = { apih_lista_hitos: cmdLectura(listaHitos), apih_lista_bitacora: cmdLectura(listaBitacora) };
