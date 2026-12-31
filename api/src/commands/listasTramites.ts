/* Lecturas por pantalla de decisiones, cambios y compromisos (docs/contrato-lectura.md): abiertos primero, por fecha, con sus totales.
 * Azure SQL las resuelve con apih.tramites (V016); el almacén en memoria calcula sobre las filas y sirve de referencia. */
import { T, isObj, isArr, type Obj } from '../lib/j.js';
import { add } from '../lib/fecha.js';
import { jd, type Ctx } from '../domain/ctx.js';
import type { ClaseTramite, ConsultaTramites, GrupoTramites, PaginaTramites } from '../store/types.js';
import { vis } from '../domain/lectura.js';
import { sinMontos } from '../domain/registros.js';
import { palabras, terminos, TOPE_BUSQUEDA } from '../domain/palabras.js';
import { alcance, LIMITE_DEF, LIMITE_MAX } from './listas.js';
import { cmdLectura } from './tipos.js';

const ESTADO_DEF: Record<ClaseTramite, string> = { dec: 'Pendiente', cam: 'Solicitado', acu: 'Abierto' };
const LISTA: Record<ClaseTramite, string> = { dec: 'APIH_Decisiones', cam: 'APIH_Cambios', acu: 'APIH_Compromisos' };

async function consulta(ctx: Ctx, clase: ClaseTramite, a: Obj): Promise<ConsultaTramites> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const p = await ctx.perfil();
  return {
    clase, alcance: (await alcance(ctx)).alcance, area: s('area') === 'Todas' ? '' : s('area'), persona: s('persona'), q: s('q'), ini: s('ini'), tipo: s('tipo'),
    estado: typeof f.estado === 'string' ? f.estado : ESTADO_DEF[clase], vista: clase !== 'acu' ? '' : s('vista') === 'deben' || s('vista') === 'todos' ? s('vista') : 'debo',
    yo: p?.nombre ?? '', hoy: await ctx.hoy(), cursor: typeof a.p_cursor === 'string' ? a.p_cursor : '',
    limite: Math.min(LIMITE_MAX, Math.max(1, Math.trunc(Number(a.p_limite ?? LIMITE_DEF) || LIMITE_DEF))),
  };
}

const suma = (g: GrupoTramites[], cuando: (x: GrupoTramites) => boolean = () => true): number => g.reduce((n, x) => n + (cuando(x) ? x.n : 0), 0);
/** ¿el estado del grupo entra en el filtro de la tabla? En compromisos el filtro es Abierto / Cerrado. */
export const conEstado = (c: ConsultaTramites, abierto: boolean, estado: string): boolean => !c.estado || (c.clase === 'acu' ? (c.estado === 'Abierto') === abierto : estado === c.estado);

/** Contadores de cada pantalla desde los grupos */
function contar(c: ConsultaTramites, r: PaginaTramites): Obj {
  if (c.clase === 'dec') {
    const tipos = [...new Set(r.grupos.map(x => x.tipo))].sort();
    return { porTipo: tipos.map(tipo => ({ tipo, pendientes: suma(r.grupos, x => x.tipo === tipo && x.abierto), resueltas: suma(r.grupos, x => x.tipo === tipo && !x.abierto) })) };
  }
  if (c.clase === 'cam') {
    const n = (e: string) => suma(r.grupos, x => x.estado === e);
    return { totales: { Solicitado: n('Solicitado'), Aprobado: n('Aprobado'), Rechazado: n('Rechazado'), todos: suma(r.grupos) } };
  }
  const semana = add(c.hoy, 7)!;
  const base = c.vista === 'debo' ? r.debo : c.vista === 'deben' ? r.deben : r.grupos;
  return {
    totales: {
      abiertos: suma(base, x => x.abierto), vencidos: suma(base, x => x.abierto && x.fecha !== '' && x.fecha < c.hoy),
      semana: suma(base, x => x.abierto && x.fecha >= c.hoy && x.fecha <= semana), cumplidos: suma(base, x => x.estado === 'Cumplido'),
    },
    vistas: { debo: suma(r.debo, x => x.abierto), deben: suma(r.deben, x => x.abierto), todos: suma(r.grupos, x => x.abierto) },
  };
}

/** total de la tabla cuando sale de los grupos; null = hay filtros que los grupos no cubren */
function totalDeGrupos(c: ConsultaTramites, r: PaginaTramites): number {
  const base = c.clase === 'acu' && c.vista === 'debo' ? r.debo : c.clase === 'acu' && c.vista === 'deben' ? r.deben : r.grupos;
  return suma(base, x => (!c.tipo || x.tipo === c.tipo) && conEstado(c, x.abierto, x.estado));
}

/** El registro tal como lo puede ver la persona; en los compromisos de comité, solo ese punto del acta */
async function filaVisible(ctx: Ctx, x: PaginaTramites['filas'][number]): Promise<Obj> {
  const ve = await ctx.veMontos(), claves = (await ctx.uow.meta()).claves_monto;
  let j: any = {}; try { j = JSON.parse(x.datos.slice(3)); } catch { /* fila ilegible */ }
  if (!ve) j = sinMontos(x.origen, j, claves);
  if (x.origen !== 'APIH_Comites') return { ...j, id: x.id, iniTitulo: x.iniTitulo, src: 'acu' };
  const item: Obj = (isArr(j[x.k]) ? j[x.k][x.pos] : null) ?? {};
  const abierto = ['Abierta', 'Abierto'].includes(T(item, 'estado') ?? '');
  return { id: x.id, texto: item.texto ?? '', resp: item.resp ?? '', de: '', limite: item.limite ?? null, ini: item.ini || null, estado: abierto ? 'Abierto' : 'Cumplido', tema: '', iniTitulo: x.iniTitulo, src: 'com', c: x.reg, k: x.k, comiteFecha: j.fecha ?? null };
}

export async function listaTramites(ctx: Ctx, clase: ClaseTramite, a: Obj, referencia = false): Promise<Obj> {
  const c = await consulta(ctx, clase, a);
  const nada = (await ctx.rol()) === null;
  const indexada = referencia || nada ? undefined : ctx.uow.backend.tramitesPagina?.bind(ctx.uow.backend);
  const r: PaginaTramites = nada ? { filas: [], grupos: [], debo: [], deben: [], total: null } : indexada ? await indexada(c) : await deReferencia(ctx, c);
  const n = r.total ?? totalDeGrupos(c, r), vistas = r.filas.slice(0, c.limite), filas: Obj[] = [];
  for (const x of vistas) filas.push(await filaVisible(ctx, x));
  return {
    filas, cursor: r.filas.length > c.limite ? vistas[vistas.length - 1].clave : null,
    ...(terminos(c.q).length && n > TOPE_BUSQUEDA ? { total: TOPE_BUSQUEDA, totalMinimo: true } : { total: n }),
    ...contar(c, r),
  };
}

/** El mismo resultado calculado sobre las filas: almacén en memoria y comparación */
async function deReferencia(ctx: Ctx, c: ConsultaTramites): Promise<PaginaTramites> {
  // para filtrar se usa la iniciativa real; el título solo se entrega (y se busca) si la persona la puede ver
  const inis: Record<string, Obj> = {}, titulos: Record<string, string | null> = {};
  for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) for (const r of await ctx.uow.rows(l)) { const j = jd(r); if (j) inis[r.id] = j; }
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) titulos[r.id] = T(r.j, 'titulo');
  type Item = PaginaTramites['filas'][number] & { ini: string; tipo: string; estado: string; abierto: boolean; persona: string; de: string; fecha: string; busca: string };
  const items: Item[] = [];
  const agregar = (origen: string, reg: string, k: string, pos: number, j: Obj, datos: string, campos: Pick<Item, 'id' | 'estado' | 'persona' | 'de' | 'fecha' | 'busca'>) => {
    const ini = T(j, 'ini') ?? '', abierto = campos.estado === ESTADO_DEF[c.clase];
    items.push({ origen, reg, k, pos, datos, ini, tipo: T(j, 'tipo') ?? '', abierto, iniTitulo: titulos[ini] ?? null, ...campos,
      clave: `${abierto ? 0 : 1}|${campos.fecha === '' && c.clase !== 'cam' ? '9' : campos.fecha}|${campos.id}|${reg}|${k}|${pos}` });
  };
  for (const r of await vis(ctx, LISTA[c.clase])) {
    const j = r.j, t = (k: string) => T(j, k) ?? '';
    agregar(r.lista, r.id, '', 0, j, 'p1.' + JSON.stringify(j), {
      id: r.id, estado: t('estado'), persona: c.clase === 'acu' ? t('resp') : t('solicita'), de: c.clase === 'acu' ? t('de') : '', fecha: c.clase === 'cam' ? t('creada') : t('limite'),
      busca: (c.clase === 'dec' ? [t('titulo'), t('recomendacion')] : c.clase === 'cam' ? [t('desc'), t('motivo'), t('solicita')] : [t('texto'), t('resp'), t('de'), t('tema')]).join(' '),
    });
  }
  if (c.clase === 'acu') for (const r of await vis(ctx, 'APIH_Comites')) for (const k of ['acciones', 'compromisos']) (isArr(r.j[k]) ? (r.j[k] as any[]) : []).forEach((x, pos) => {
    if (!isObj(x)) return;
    const t = (n: string) => T(x, n) ?? '';
    agregar('APIH_Comites', r.id, k, pos, x, 'p1.' + JSON.stringify(r.j), { id: t('id'), estado: ['Abierta', 'Abierto'].includes(t('estado')) ? 'Abierto' : 'Cumplido', persona: t('resp'), de: '', fecha: t('limite'), busca: [t('texto'), t('resp')].join(' ') });
  });
  const vivos = items.filter(x => !(inis[x.ini] && T(inis[x.ini], 'estado') === 'Stand By'));
  const enFiltro = (x: Item) => { const i = inis[x.ini];
    return !(i && c.area && !(T(i, 'area') ?? '').split(',').map(v => v.trim()).includes(c.area)) && !(c.persona && (x.persona || (i ? T(i, 'lider') : '') || '') !== c.persona); };
  const universo = vivos.filter(enFiltro);
  const de = (x: Item) => x.de === c.yo && x.persona !== c.yo;
  const busca = terminos(c.q);
  const tabla = universo.filter(x => (c.clase !== 'acu' || c.vista === 'todos' || (c.vista === 'debo' ? x.persona === c.yo : de(x))) && conEstado(c, x.abierto, x.estado) && (!c.tipo || x.tipo === c.tipo) &&
    (!c.ini || (c.ini === '__gen' ? !x.ini : x.ini === c.ini)) && (!busca.length || (hay => busca.every(t => hay.some(p => p.startsWith(t))))(palabras(`${x.busca} ${x.iniTitulo ?? ''}`))))
    .sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
  const grupo = (x: Item): GrupoTramites => ({ tipo: x.tipo, estado: x.estado, abierto: x.abierto, fecha: c.clase === 'acu' ? x.fecha : '', n: 1 });
  return {
    filas: (c.cursor ? tabla.filter(x => x.clave > c.cursor) : tabla).slice(0, c.limite + 1), total: tabla.length,
    // en decisiones y cambios los contadores no dependen de los filtros globales (así los muestra la pantalla)
    grupos: (c.clase === 'acu' ? universo : vivos).map(grupo),
    debo: c.clase === 'acu' ? universo.filter(x => x.persona === c.yo).map(grupo) : [], deben: c.clase === 'acu' ? universo.filter(de).map(grupo) : [],
  };
}

export const listasTramites = {
  apih_lista_decisiones: cmdLectura((ctx, a) => listaTramites(ctx, 'dec', a)),
  apih_lista_cambios: cmdLectura((ctx, a) => listaTramites(ctx, 'cam', a)),
  apih_lista_compromisos: cmdLectura((ctx, a) => listaTramites(ctx, 'acu', a)),
};
