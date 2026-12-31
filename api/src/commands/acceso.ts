/* Identidad, perfiles y «Ver como» (apih_contexto, apih_usuarios, apih_guardar_usuario, apih_desactivar_usuario, apih_ver_como, apih_solicitar_acceso, apih_personas). */
import { T, arr, deny, err, isArr, isObj, noExiste, txt, type Obj } from '../lib/j.js';
import { CFG_DEF, Ctx, areas, restringido } from '../domain/ctx.js';
import { cmdEscritura, cmdLectura, bool } from './tipos.js';
import { conflicto, exigirSinCambios } from '../domain/concurrencia.js';
import type { Perfil } from '../store/types.js';

/* Edición concurrente: `antes` es la cuenta como la veía quien administra, con las claves de apih_usuarios */
function sinCambiosPerfil(p: Perfil, np: Perfil, antes: Obj): void {
  const lista = (v: any) => (isArr(v) ? v.map(String).sort() : []);
  const de = (q: Perfil): Obj => ({ nombre: q.nombre ?? '', cargo: q.cargo, appRol: q.app_rol, areas: lista(q.areas), proyectos: lista(q.proyectos), veTodo: q.ve_todo, veMontos: q.ve_montos, gobierna: q.gobierna, activo: q.activo });
  const cur = de(p), nue = de(np);
  for (const k of Object.keys(cur)) if (Object.hasOwn(antes, k)) exigirSinCambios(cur[k], k === 'areas' || k === 'proyectos' ? lista(antes[k]) : antes[k], nue[k], k);
  // una solicitud que otra persona ya resolvió (activó o rechazó) no se resuelve de nuevo encima
  if (antes.pendiente === true && !p.pendiente && (p.activo !== np.activo || p.app_rol !== np.app_rol)) conflicto('pendiente');
}

const cmpEs = (a: string, b: string) => a.localeCompare(b, 'es');

/** apih_contexto: lo que la SPA necesita saber de la sesión (permisos, áreas, bandera de solo lectura) */
export async function contexto(ctx: Ctx): Promise<Obj | null> {
  const p = await ctx.perfil();
  if (!p) return null;
  const cfg = await ctx.cfg();
  const restr = restringido(p);
  const veTodo = !restr && (p.rol === 'admin' || p.app_rol === 'Responsable' || p.ve_todo);
  let todas: string[];
  if (isArr(cfg.areas) && cfg.areas.length > 0) todas = cfg.areas.map(String);
  else {
    const s = new Set<string>();
    for (const q of await ctx.uow.perfiles()) q.areas.forEach(a => { if (a !== '') s.add(a); });
    for (const r of await ctx.uow.todas()) areas(r.area).filter(a => !a.startsWith('@')).forEach(a => s.add(a));
    todas = [...s].sort(cmpEs);
  }
  const mias = (a: string[]) => a.filter(x => x === 'Transversal' || p.areas.includes(x));
  const sl = await ctx.soloLectura();
  return {
    email: p.email, nombre: p.nombre ? p.nombre : p.email, cargo: p.cargo, rol: p.rol, appRol: p.app_rol,
    areas: p.areas, proyectos: p.proyectos, veTodo, veMontos: p.rol === 'admin' || p.ve_montos,
    gobierna: await ctx.gobierna(), esAdmin: p.rol === 'admin', puedeVerAnalisis: p.rol === 'admin',
    editaTodo: p.rol === 'admin' && !sl, soloLectura: sl, congelado: await ctx.congelado(),
    comoDe: (await ctx.impersonando()) ? ctx.real : null,
    restringido: restr,
    areasVisibles: restr ? [] : veTodo ? todas : mias(todas),
    areasEditables: restr || sl || p.rol === 'lector' ? [] : p.rol === 'admin' ? todas : mias(todas),
  };
}

const soloAdmin = async (ctx: Ctx) => { if ((await ctx.rol()) !== 'admin') deny('solo Administra gestiona usuarios'); };

export const acceso = {
  /** Valores por defecto de los parámetros de negocio (única fuente) */
  apih_defaults: cmdLectura(async () => ({ ...CFG_DEF })),
  apih_contexto: cmdLectura(async ctx => contexto(ctx)),

  apih_usuarios: cmdLectura(async ctx => {
    await soloAdmin(ctx);
    const ps = await ctx.uow.perfiles();
    const k = (p: Perfil) => (p.nombre ? p.nombre : p.email).toLowerCase();
    ps.sort((a, b) => Number(b.pendiente) - Number(a.pendiente) || Number(b.activo) - Number(a.activo) || cmpEs(k(a), k(b)));
    return ps.map(p => ({ email: p.email, nombre: p.nombre ?? '', cargo: p.cargo, appRol: p.app_rol, areas: p.areas, proyectos: p.proyectos, veTodo: p.ve_todo, veMontos: p.ve_montos, gobierna: p.gobierna, activo: p.activo, pendiente: p.pendiente, solicitado: p.solicitado }));
  }),

  apih_personas: cmdLectura(async ctx => {
    if ((await ctx.rol()) === null) return [];
    const ps = (await ctx.uow.perfiles()).filter(p => p.activo);
    const n = (p: Perfil) => (p.nombre ? p.nombre : p.email);
    ps.sort((a, b) => cmpEs(n(a), n(b)));
    return ps.map(p => ({ n: n(p), correo: p.email, cargo: p.cargo, rol: p.app_rol, area: p.areas.join(','), veTodo: p.rol === 'admin' || p.app_rol === 'Responsable' || p.ve_todo, capacidad: p.capacidad }));
  }),

  apih_ver_como: cmdEscritura(async (ctx, a) => {
    const real = ctx.real, c = (a.p_email ?? '').toString().trim().toLowerCase();
    const adm = await ctx.uow.perfil(real);
    if (!adm || adm.rol !== 'admin' || !adm.activo) deny('«Ver como» es exclusivo del administrador');
    if (c === '') { ctx.uow.setSesion(real, null); ctx.resetIdentidad(); return contexto(ctx); }
    const tgt = await ctx.uow.perfil(c);
    if (!tgt || !tgt.activo) err(`no existe un perfil activo para ${c}`);
    ctx.uow.setSesion(real, c, new Date(ctx.uow.now().getTime() + 4 * 3600_000).toISOString());
    ctx.resetIdentidad();
    return contexto(ctx);
  }),

  apih_solicitar_acceso: cmdEscritura(async (ctx, a) => {
    const em = await ctx.email();
    if (em === '') deny('sin sesión');
    let p = await ctx.uow.perfil(em);
    if (!p) {
      const nombre = txt({ n: a.p_nombre }, 'n') ?? txt({ n: ctx.principal.nombre }, 'n') ?? em.split('@')[0];
      p = { email: em, nombre: [...nombre].slice(0, 80).join(''), rol: 'lector', app_rol: 'Invitado', areas: [], ve_todo: false, ve_montos: false, gobierna: false, activo: false, cargo: '', capacidad: null, proyectos: [], pendiente: true, solicitado: ctx.uow.now().toISOString() };
      await ctx.uow.putPerfil(p);
    }
    return { email: em, estado: p.activo ? 'activo' : p.pendiente ? 'pendiente' : 'inactivo' };
  }),

  apih_desactivar_usuario: cmdEscritura(async (ctx, a) => {
    await soloAdmin(ctx);
    const em = (a.p_email ?? '').toString().trim().toLowerCase();
    if (em === (await ctx.email())) err('no puedes desactivar tu propio acceso', 'email');
    const p = await ctx.uow.perfil(em);
    if (!p) noExiste(`el usuario ${em} no existe`);
    await ctx.uow.putPerfil({ ...p!, activo: false, pendiente: false });
    ctx.uow.audit({ email: await ctx.email(), accion: 'usuario: desactivado', lista: 'perfiles', id_registro: em, area: null });
    return { email: em, activo: false };
  }),

  apih_guardar_usuario: cmdEscritura(async (ctx, a) => {
    await soloAdmin(ctx);
    const em = (a.p_email ?? '').toString().trim().toLowerCase(), d: Obj = isObj(a.p_datos) ? a.p_datos : {};
    const p = await ctx.uow.perfil(em);
    if (!p) noExiste(`el usuario ${em} no existe`);
    const ar = txt(d, 'appRol') ?? p!.app_rol;
    if (!['Administra', 'Responsable', 'Colaborador', 'Invitado'].includes(ar)) err('elige un rol: Administra, Responsable, Colaborador o Invitado', 'appRol');
    const rl = ar === 'Administra' ? 'admin' : ar === 'Invitado' ? 'lector' : 'editor';
    const act = d.activo === undefined || d.activo === null ? true : bool(d.activo);
    // manda el grupo de Entra (p.rol lo refleja): aquí solo se elige entre los roles de ese grupo. Una solicitud pendiente aún no tiene grupo conocido.
    if (!p!.pendiente && rl !== p!.rol) err(`el grupo de Entra de esta persona solo admite ${p!.rol === 'admin' ? 'Administra' : p!.rol === 'lector' ? 'Invitado' : 'Responsable o Colaborador'}; para cambiarlo, muévela de grupo en Entra`, 'appRol');
    if (em === (await ctx.email()) && (ar !== 'Administra' || !act)) err('no puedes quitarte tu propio acceso de Administra', 'appRol');
    const lst = (v: any, def: string[]) => [...new Set((isArr(v) ? v : def).map((x: any) => String(x).trim()).filter((x: string) => x !== ''))];
    const arr_ = lst(d.areas, p!.areas).filter(x => !x.startsWith('@'));
    const prs = lst(d.proyectos, p!.proyectos);
    for (const ap of prs) if (!(await ctx.ini(ap))) err(`la iniciativa ${ap} no existe`, 'proyectos');
    const np: Perfil = {
      ...p!, app_rol: ar as Perfil['app_rol'], rol: rl as Perfil['rol'], nombre: txt(d, 'nombre') ?? p!.nombre,
      cargo: 'cargo' in d ? (T(d, 'cargo') ?? '').trim() : p!.cargo, areas: arr_, proyectos: prs,
      ve_todo: d.veTodo != null ? bool(d.veTodo) : p!.ve_todo, ve_montos: d.veMontos != null ? bool(d.veMontos) : p!.ve_montos,
      gobierna: d.gobierna != null ? bool(d.gobierna) : p!.gobierna, activo: act, pendiente: false,
    };
    if (isObj(a.p_antes)) sinCambiosPerfil(p!, np, a.p_antes);
    await ctx.uow.putPerfil(np);
    ctx.uow.audit({ email: await ctx.email(), accion: 'usuario: ' + ar + (act ? '' : ' (inactivo)'), lista: 'perfiles', id_registro: em, area: arr_.join(',') });
    return { email: em, appRol: ar, activo: act };
  }),
};
void arr;
