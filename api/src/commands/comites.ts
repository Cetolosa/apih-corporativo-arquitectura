/* Comités: apih_guardar_comite, apih_comite_agregar/quitar/marcar/cerrar/armar/sugerido. */
import { T, arr, deny, err, isArr, isObj, merge, noExiste, txt, limpiar, type Obj } from '../lib/j.js';
import { compararConAntes, sinCambiosAjenos } from '../domain/concurrencia.js';
import { fmtFecha } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { bitacora, escribirPlano, exigirCampos, nuevoId } from '../domain/pipeline.js';
import { cmdEscritura, bool } from './tipos.js';
import { randomBytes } from 'node:crypto';

/** apih_comite_leer: el comité (solo quien gobierna lo gestiona) */
async function leer(ctx: Ctx, id: string): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  const r = await ctx.uow.row('APIH_Comites', id);
  if (!r) noExiste(`el comité ${id} no existe`);
  if (!(await ctx.escribe('APIH_Comites', id, null))) deny('solo quien gobierna puede gestionar comités');
  return jd(r) ?? {};
}
const coleccion = (x: Obj, col: string): any[] => (isArr(x[col]) ? x[col] : []);
const hex4 = (): string => randomBytes(2).toString('hex');

export async function guardarComite(ctx: Ctx, pId: string | null, pDatos: Obj): Promise<Obj> {
  await exigirCampos(ctx, 'APIH_Comites', pDatos);
  const nw = pId == null || pId.trim() === '', cfg = await ctx.cfg();
  let x0: Obj = {};
  if (nw) {
    if ((await ctx.rol()) === null) deny('sin perfil');
    if (!(await ctx.escribe('APIH_Comites', 'COM-000', null))) deny('solo quien gobierna puede gestionar comités');
  } else x0 = await leer(ctx, pId!);
  let x = merge(x0, limpiar(pDatos, ['id', 'participantes', 'temas', 'decisiones', 'acciones', 'compromisos', 'narrativa', 'area']));
  if (nw) {
    const p = await ctx.uow.perfil(await ctx.email());
    const yo = p ? (p.nombre ? p.nombre : p.email) : null;
    const parts = [{ n: yo, rol: 'PMO / IT Business Partner', asistio: false }, ...arr(cfg.comiteParts).map(v => ({ n: String(v), rol: 'Participante', asistio: false }))];
    x = merge({ participantes: parts, temas: [], decisiones: [], acciones: [], compromisos: [], narrativa: '' }, x);
  }
  if (txt(x, 'nombre') === null) err('escribe el nombre del comité', 'nombre');
  if (txt(x, 'fecha') === null) err('la fecha es obligatoria', 'fecha');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(T(x, 'fecha') ?? '')) err('fecha inválida', 'fecha');
  if (txt(x, 'hora') !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(T(x, 'hora') ?? '')) err('hora inválida', 'hora');
  if (!['Programado', 'Realizado', 'Cancelado'].includes(T(x, 'estado') ?? 'Programado')) err('estado inválido', 'estado');
  x = merge({ estado: 'Programado' }, x);
  const id_ = nw ? await nuevoId(ctx, 'APIH_Comites', 'COM') : pId!;
  await escribirPlano(ctx, 'APIH_Comites', id_, x);
  if (nw) await bitacora(ctx, null, 'Cambio', 'Comité programado: ' + fmtFecha(T(x, 'fecha')));
  return { id: id_ };
}

export async function comiteAgregar(ctx: Ctx, pId: string, col: string, item: Obj): Promise<Obj> {
  const x = await leer(ctx, pId);
  if (!['temas', 'participantes', 'acciones', 'compromisos'].includes(col)) err(`colección inválida ${col}`);
  const a = coleccion(x, col);
  let it: Obj, nid: string | null = null;
  if (col === 'temas') {
    if (txt(item, 't') === null) err('escribe el tema', 't');
    if (txt(item, 'ini') !== null) {
      const ir = await ctx.ini(T(item, 'ini')!);
      if (!ir || !(await ctx.ve(ir))) err('la iniciativa no existe', 'ini');
    }
    it = { t: T(item, 't')!.trim(), ini: txt(item, 'ini'), notas: T(item, 'notas') ?? '' };
  } else if (col === 'participantes') {
    if (txt(item, 'n') === null) err('indica el nombre', 'n');
    it = { n: T(item, 'n')!.trim(), rol: txt(item, 'rol') ?? 'Participante', asistio: false };
  } else {
    if (txt(item, 'texto') === null) err('describe la ' + (col === 'acciones' ? 'acción' : 'compromiso'), 'texto');
    if (txt(item, 'limite') !== null && !/^\d{4}-\d{2}-\d{2}$/.test(T(item, 'limite') ?? '')) err('fecha límite inválida', 'limite');
    if (txt(item, 'ini') !== null) await ctx.puedeIni(T(item, 'ini'));
    nid = (col === 'acciones' ? 'ACC-' : 'CMP-') + hex4();
    it = { id: nid, estado: col === 'acciones' ? 'Abierta' : 'Abierto', cierre: '', texto: T(item, 'texto')!.trim(), resp: T(item, 'resp') ?? '', limite: T(item, 'limite') ?? '', ini: txt(item, 'ini') };
    await bitacora(ctx, txt(item, 'ini'), 'Cambio', (col === 'acciones' ? 'Acción registrada: ' : 'Compromiso registrado: ') + it.texto);
  }
  await escribirPlano(ctx, 'APIH_Comites', pId, merge(x, { [col]: [...a, it] }));
  return { id: nid };
}
export async function comiteQuitar(ctx: Ctx, pId: string, col: string, ref: string, antes?: Obj): Promise<Obj> {
  const x = await leer(ctx, pId);
  if (!['temas', 'acciones', 'compromisos'].includes(col)) err(`colección inválida ${col}`);
  let a = coleccion(x, col);
  if (col === 'temas') {
    if (!/^\d+$/.test(ref ?? '') || Number(ref) >= a.length) noExiste(`el tema ${ref} no existe`);
    if (antes) compararConAntes(a[Number(ref)], antes, antes);   // el número de orden pudo pasar a otro tema
    a = a.filter((_, i) => i !== Number(ref));
  } else {
    if (!a.some(v => T(v, 'id') === ref)) noExiste(`${ref} no existe`);
    a = a.filter(v => T(v, 'id') !== ref);
  }
  await escribirPlano(ctx, 'APIH_Comites', pId, merge(x, { [col]: a }));
  return {};
}
export async function comiteMarcar(ctx: Ctx, pId: string, col: string, ref: string, valor: boolean): Promise<Obj> {
  const x = await leer(ctx, pId);
  if (!['participantes', 'acciones', 'compromisos'].includes(col)) err(`colección inválida ${col}`);
  const a = coleccion(x, col).map(v => (isObj(v) ? { ...v } : v));
  if (col === 'participantes') {
    if (!/^\d+$/.test(ref ?? '') || Number(ref) >= a.length) noExiste(`el participante ${ref} no existe`);
    if (!!(a[Number(ref)] as Obj).asistio === !!valor) return {};   // ya está así: no se repite la escritura
    a[Number(ref)] = merge(a[Number(ref)], { asistio: !!valor });
  } else {
    const n = a.findIndex(v => T(v, 'id') === ref);
    if (n < 0) noExiste(`${ref} no existe`);
    const it = a[n];
    const estado = valor ? (col === 'acciones' ? 'Cerrada' : 'Cumplido') : col === 'acciones' ? 'Abierta' : 'Abierto';
    if (T(it, 'estado') === estado) return {};   // lo dejó así otra persona: ni escritura ni bitácora repetidas
    a[n] = merge(it, { estado });
    await bitacora(ctx, T(it, 'ini'), 'Actualización', (col === 'acciones' ? 'Acción ' : 'Compromiso ') + (valor ? 'cumplido/a: ' : 'reabierto/a: ') + (T(it, 'texto') ?? ''));
  }
  await escribirPlano(ctx, 'APIH_Comites', pId, merge(x, { [col]: a }));
  return {};
}
export async function comiteCerrar(ctx: Ctx, pId: string): Promise<Obj> {
  const x = await leer(ctx, pId);
  if (T(x, 'estado') === 'Realizado') err('la sesión ya está cerrada', 'estado');
  await escribirPlano(ctx, 'APIH_Comites', pId, merge(x, { estado: 'Realizado' }));
  const n = (k: string) => (isArr(x[k]) ? x[k].length : 0);
  await bitacora(ctx, null, 'Cambio', `Comité realizado (${fmtFecha(T(x, 'fecha'))}): ${n('temas')} temas, ${n('decisiones')} decisiones, ${n('acciones') + n('compromisos')} acciones/compromisos`);
  return {};
}
const viva = (lista: string, j: Obj): boolean => {
  const e = T(j, 'estado');
  if (e === null) return false;
  return lista === 'APIH_Propuestas' ? !['Aprobada', 'Rechazada', 'Retirada', 'Stand By'].includes(e) : !['Finalizado', 'Cancelado', 'Stand By'].includes(e);
};
export async function comiteArmar(ctx: Ctx, pId: string, tipo: string): Promise<Obj> {
  const x = await leer(ctx, pId), prop = tipo === 'prop';
  let a = coleccion(x, 'temas');
  const n0 = a.length;
  for (const d of await ctx.uow.rows('APIH_Decisiones')) {
    const j = jd(d);
    if (!j || T(j, 'estado') !== 'Pendiente') continue;
    const i = await ctx.ini(T(j, 'ini') ?? '');
    if (!i || !(await ctx.veArea(i.area)) || (i.lista === 'APIH_Propuestas') !== prop) continue;
    const t = 'Decidir: ' + (T(j, 'titulo') ?? '');
    if (!a.some(v => T(v, 't') === t && (T(v, 'ini') ?? '') === T(j, 'ini'))) a = [...a, { t, ini: T(j, 'ini'), notas: '' }];
  }
  if (prop) {
    for (const i of await ctx.uow.rows('APIH_Propuestas')) {
      const j = jd(i);
      if (!j || !viva(i.lista, j) || !(await ctx.veArea(i.area))) continue;
      const t = 'Revisar propuesta: ' + (T(j, 'titulo') ?? '');
      if (!a.some(v => T(v, 't') === t && (T(v, 'ini') ?? '') === i.id)) a = [...a, { t, ini: i.id, notas: '' }];
    }
  }
  if (a.length > n0) await escribirPlano(ctx, 'APIH_Comites', pId, merge(x, { temas: a }));
  return { agregados: a.length - n0 };
}
export async function comiteSugerido(ctx: Ctx, pId: string, pIni: string): Promise<Obj> {
  const x = await leer(ctx, pId), ir = await ctx.ini(pIni);
  if (!ir || !(await ctx.veArea(ir.area))) err('la iniciativa no existe', 'ini');
  const a = [...coleccion(x, 'temas'), { t: (ir!.lista === 'APIH_Propuestas' ? 'Decidir: ' : 'Seguimiento: ') + (T(jd(ir)!, 'titulo') ?? ''), ini: pIni, notas: '' }];
  await escribirPlano(ctx, 'APIH_Comites', pId, merge(x, { temas: a }));
  return {};
}

export const comites = {
  apih_guardar_comite: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, 'APIH_Comites', a); return guardarComite(ctx, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_comite_agregar: cmdEscritura(async (ctx, a) => comiteAgregar(ctx, a.p_id, a.p_col, isObj(a.p_item) ? a.p_item : {})),
  apih_comite_quitar: cmdEscritura(async (ctx, a) => comiteQuitar(ctx, a.p_id, a.p_col, a.p_ref, isObj(a.p_antes) ? a.p_antes : undefined)),
  apih_comite_marcar: cmdEscritura(async (ctx, a) => comiteMarcar(ctx, a.p_id, a.p_col, a.p_ref, bool(a.p_valor))),
  apih_comite_cerrar: cmdEscritura(async (ctx, a) => comiteCerrar(ctx, a.p_id)),
  apih_comite_armar: cmdEscritura(async (ctx, a) => comiteArmar(ctx, a.p_id, a.p_tipo)),
  apih_comite_sugerido: cmdEscritura(async (ctx, a) => comiteSugerido(ctx, a.p_id, a.p_ini)),
};
export { viva };
