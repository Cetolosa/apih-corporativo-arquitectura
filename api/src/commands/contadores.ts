/* Contadores del menú (docs/contrato-lectura.md): las mismas reglas que mostraba la pantalla, calculadas en el servidor sobre lo que la persona ve.
 * Azure SQL cuenta en las tablas indexadas; el cálculo sobre las listas es la referencia y atiende el filtro por persona. */
import { ApihError, T, isObj, type Obj } from '../lib/j.js';
import { Ctx } from '../domain/ctx.js';
import { vis } from '../domain/lectura.js';
import { estaHecha } from '../domain/resumen.js';
import { alcance, esDe, inisDe, umbrales } from './listas.js';
import { cmdLectura } from './tipos.js';

/** Iniciativas visibles y los filtros globales de la pantalla (área y persona) */
/** `acotar`: las iniciativas que envió la pantalla para la persona (p_filtros.inis); el cálculo sobre las listas las cruza con las que arma aquí */
export async function filtroGlobal(ctx: Ctx, area: string, persona: string, acotar: string[] | null = null) {
  const enviada = esDe(acotar);
  const inis = new Map<string, { j: Obj; prop: boolean }>();
  for (const r of await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')) inis.set(r.id, { j: r.j, prop: r.lista === 'APIH_Propuestas' || T(r.j, 'tipo') === 'Propuesta' });
  const hitos = await vis(ctx, 'APIH_Hitos'), riesgos = await vis(ctx, 'APIH_Riesgos'), decisiones = await vis(ctx, 'APIH_Decisiones'), comites = await vis(ctx, 'APIH_Comites');
  const sb = (ini: string): boolean => { const i = inis.get(ini); return !!i && T(i.j, 'estado') === 'Stand By'; };
  const viva = (id: string): boolean => { const i = inis.get(id)!; return !sb(id) && !estaHecha(i.prop, T(i.j, 'estado') ?? ''); };
  const actas = comites.flatMap(c => ['acciones', 'compromisos'].flatMap(k => (Array.isArray(c.j[k]) ? (c.j[k] as Obj[]).filter(isObj) : [])));
  // filtro por persona: iniciativas en las que participa (lidera, patrocina, solicita o tiene algo a su nombre)
  let suyas: Set<string> | null = null;
  if (persona) {
    const set = (suyas = new Set<string>()), sumar = (nombre: string | null, id: string): void => { if (nombre === persona && id) set.add(id); };
    for (const [id, i] of inis) for (const k of ['lider', 'sponsor', 'negocio', 'propuestoPor', 'solicita']) for (const x of (T(i.j, k) ?? '').split(/\s+-\s+|,/)) sumar(x.trim(), id);
    for (const r of hitos) sumar(T(r.j, 'resp'), T(r.j, 'ini') ?? '');
    for (const r of riesgos) sumar(T(r.j, 'dueno'), T(r.j, 'ini') ?? '');
    for (const r of decisiones) if (!sb(T(r.j, 'ini') ?? '')) sumar(T(r.j, 'solicita'), T(r.j, 'ini') ?? '');
    for (const x of actas) sumar(T(x, 'resp'), T(x, 'ini') ?? '');
  }
  const enFiltro = (id: string): boolean => (!area || (T(inis.get(id)!.j, 'area') ?? '').split(',').map(x => x.trim()).includes(area)) && (!suyas || suyas.has(id)) && enviada(id);
  return { inis, hitos, riesgos, decisiones, actas, sb, viva, enFiltro };
}

export async function contadores(ctx: Ctx, a: Obj, referencia = false): Promise<Obj> {
  const nada = { propuestas: 0, riesgos: 0, hitos: 0, compromisos: 0, cambios: 0, decisiones: 0 };
  if ((await ctx.rol()) === null) return nada;
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const s = (k: string): string => (typeof f[k] === 'string' ? (f[k] as string) : '');
  const area = s('area') === 'Todas' ? '' : s('area'), persona = s('persona'), yo = (await ctx.perfil())?.nombre ?? '', hoy = await ctx.hoy();
  // con un almacén indexado se cuenta en la base. Con filtro por persona, la pantalla envía las iniciativas en que participa (p_filtros.inis);
  // si no las envía, se recorren las listas para armarlas aquí
  const suyas = persona ? inisDe(f) : null;
  const indexada = referencia || (persona && !suyas) ? undefined : ctx.uow.backend.contadores?.bind(ctx.uow.backend);
  if (indexada) return { ...(await indexada({ ...(await alcance(ctx)), area, yo, hoy, ...(await umbrales(ctx)), inis: suyas })) };
  const { inis, hitos, riesgos, decisiones, actas, sb, viva, enFiltro } = await filtroGlobal(ctx, area, persona, suyas);
  const { umbral, propios } = await umbrales(ctx), deLider = new Map(propios.map(p => [p.lider, p.u]));
  const critico = (r: Obj, ini: string): boolean => (T(r, 'estado') ?? '') !== 'Cerrado'
    && (Number(T(r, 'prob')) || 0) * (Number(T(r, 'imp')) || 0) >= (deLider.get((T(inis.get(ini)?.j ?? {}, 'lider') ?? '').trim().toLowerCase()) ?? umbral);
  const vencido = (abierto: boolean, resp: string | null, limite: string | null, ini: string): boolean =>
    abierto && resp === yo && !!limite && limite < hoy && (!inis.has(ini) || (enFiltro(ini) && !sb(ini)));
  const compromisos = (await vis(ctx, 'APIH_Compromisos')).filter(r => !sb(T(r.j, 'ini') ?? '') && vencido(T(r.j, 'estado') === 'Abierto', T(r.j, 'resp'), T(r.j, 'limite'), T(r.j, 'ini') ?? '')).length
    + actas.filter(x => vencido(['Abierta', 'Abierto'].includes(T(x, 'estado') ?? ''), T(x, 'resp'), T(x, 'limite'), T(x, 'ini') ?? '')).length;
  return {
    propuestas: [...inis].filter(([id, i]) => i.prop && viva(id) && enFiltro(id)).length,
    riesgos: riesgos.filter(r => { const ini = T(r.j, 'ini') ?? ''; return !sb(ini) && critico(r.j, ini) && (!inis.has(ini) || (viva(ini) && enFiltro(ini))); }).length,
    hitos: hitos.filter(r => { const ini = T(r.j, 'ini') ?? '', i = inis.get(ini); return !!i && !i.prop && viva(ini) && T(r.j, 'completado') !== 'true' && (T(r.j, 'fecha') ?? '') < hoy && enFiltro(ini); }).length,
    compromisos,
    cambios: (await vis(ctx, 'APIH_Cambios')).filter(r => T(r.j, 'estado') === 'Solicitado' && !sb(T(r.j, 'ini') ?? '')).length,
    decisiones: decisiones.filter(r => T(r.j, 'estado') === 'Pendiente' && !sb(T(r.j, 'ini') ?? '')).length
  };
}

/** Nombres del filtro «Responsable» que salen de hitos, riesgos y decisiones (los de iniciativas, comités y usuarios ya están en la pantalla) */
export async function responsables(ctx: Ctx, referencia = false): Promise<string[]> {
  if ((await ctx.rol()) === null) return [];
  const indexada = referencia ? undefined : ctx.uow.backend.responsables?.bind(ctx.uow.backend);
  if (indexada) return (await indexada(await alcance(ctx))).sort();
  const sb = new Set((await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')).filter(r => T(r.j, 'estado') === 'Stand By').map(r => r.id));
  const nombres = new Set<string>();
  for (const [lista, campo] of [['APIH_Hitos', 'resp'], ['APIH_Riesgos', 'dueno'], ['APIH_Decisiones', 'solicita']] as const) {
    for (const r of await vis(ctx, lista)) {
      const n = T(r.j, campo), ini = T(r.j, 'ini');
      if (n && ini && !(lista === 'APIH_Decisiones' && sb.has(ini))) nombres.add(n);
    }
  }
  return [...nombres].sort();
}

/** Iniciativas en las que la persona responde un hito, es dueña de un riesgo o solicita una decisión (lo demás de «sus proyectos» ya está en la pantalla).
 *  Mismas reglas de visibilidad que `responsables`. */
export async function iniciativasDe(ctx: Ctx, a: Obj, referencia = false): Promise<string[]> {
  const persona = isObj(a.p_filtros) && typeof a.p_filtros.persona === 'string' ? a.p_filtros.persona : '';
  if (!persona || persona.length > 200) throw new ApihError('falta la persona', '22023');
  if ((await ctx.rol()) === null) return [];
  const indexada = referencia ? undefined : ctx.uow.backend.iniciativasDe?.bind(ctx.uow.backend);
  if (indexada) return (await indexada(await alcance(ctx), persona)).sort();
  const sb = new Set((await vis(ctx, 'APIH_Proyectos', 'APIH_Propuestas')).filter(r => T(r.j, 'estado') === 'Stand By').map(r => r.id));
  const ids = new Set<string>();
  for (const [lista, campo] of [['APIH_Hitos', 'resp'], ['APIH_Riesgos', 'dueno'], ['APIH_Decisiones', 'solicita']] as const) {
    for (const r of await vis(ctx, lista)) {
      const ini = T(r.j, 'ini');
      if (ini && T(r.j, campo) === persona && !(lista === 'APIH_Decisiones' && sb.has(ini))) ids.add(ini);
    }
  }
  return [...ids].sort();
}

export const contadoresCmd = { apih_iniciativas_de: cmdLectura((ctx, a) => iniciativasDe(ctx, a)), apih_contadores: cmdLectura((ctx, a) => contadores(ctx, a)), apih_responsables: cmdLectura(ctx => responsables(ctx)) };
