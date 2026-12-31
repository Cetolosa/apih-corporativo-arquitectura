/* Comentarios y notas internas: el servidor asigna id, autor, correo, fecha y estado; la SPA solo envía el texto y el lugar.
   apih_nota_guardar, apih_nota_estado, apih_nota_visto, apih_nota_eliminar. */
import { T, deny, err, isArr, isObj, merge, noExiste, txt, type Obj } from '../lib/j.js';
import { horaChile } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { borrarFilaCmd, escribirPlano, exigirCampos } from '../domain/pipeline.js';
import { cmdEscritura } from './tipos.js';
import { sinCambiosAjenos } from '../domain/concurrencia.js';
import { randomBytes } from 'node:crypto';

const LISTA = 'APIH_Notas';
const nombreDe = async (ctx: Ctx): Promise<string> => { const p = await ctx.uow.perfil(await ctx.email()); return (p?.nombre ? p.nombre : p?.email) ?? ''; };
async function puedeEditar(ctx: Ctx, n: Obj): Promise<boolean> {
  const per = await ctx.uow.perfil(await ctx.email());
  return per?.rol === 'admin' || (T(n, 'correo') ?? '').toLowerCase() === (await ctx.email());
}
async function leer(ctx: Ctx, id: string): Promise<Obj> {
  const r = await ctx.uow.row(LISTA, id);
  if (!r) return noExiste(`el comentario ${id} no existe`);
  if (!(await ctx.ve(r))) deny('sin permiso para ver este comentario');
  return jd(r) ?? {};
}

export async function guardarNota(ctx: Ctx, pId: string | null, d: Obj): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  if (await ctx.soloLectura()) deny('el modo solo lectura no permite comentar');
  await exigirCampos(ctx, 'APIH_Notas', d);
  const texto = (T(d, 'texto') ?? '').trim();
  if (texto === '') err('escribe tu comentario', 'texto');
  if ([...texto].length > 2000) err('el comentario admite hasta 2000 caracteres', 'texto');
  const nw = pId == null || pId.trim() === '', interna = T(d, 'tipo') === 'interna';
  if (interna && !(await ctx.gobierna())) deny('las notas internas son del PMO (Administra o Responsable)');
  let n: Obj, id: string;
  if (nw) {
    const ini = txt(d, 'ini');
    const ir = ini === null ? null : await ctx.ini(ini);
    if (ini !== null && (!ir || !(await ctx.ve(ir)))) err('la iniciativa ' + ini + ' no existe', 'ini');   // solo en iniciativas que la persona ve
    if (interna && ini === null) err('la nota interna debe estar en una iniciativa', 'ini');
    const area = interna ? ir!.area ?? 'Transversal' : txt(d, 'area') ?? 'Transversal';
    if (!(await ctx.veArea(area)) && !interna) deny('sin permiso para comentar en esa área');
    id = 'NOT-' + Date.now().toString(36).toUpperCase() + randomBytes(2).toString('hex').toUpperCase();
    n = { id, ini, area, tipo: interna ? 'interna' : '', vista: (T(d, 'vista') ?? '').slice(0, 60), ref: (T(d, 'ref') ?? '').slice(0, 200), texto,
      autor: await nombreDe(ctx), correo: await ctx.email(), ts: (await ctx.hoy()) + 'T' + horaChile(ctx.uow.now()), estado: 'Abierto', por: '', fAb: null };
  } else {
    id = pId!; n = await leer(ctx, id);
    if (T(n, 'tipo') !== 'interna' || !(await ctx.gobierna()) || !(await puedeEditar(ctx, n))) deny('solo quien la escribió o el administrador puede editarla');
    n = merge(n, { texto, edit: true, visto: '', vistoPor: '', fVisto: null });
  }
  await escribirPlano(ctx, LISTA, id, n);
  return { id };
}
export async function estadoNota(ctx: Ctx, id: string, estado: string): Promise<Obj> {
  if (!(await ctx.gobierna())) deny('solo Administra o Responsable pueden abordar o reabrir un comentario');
  if (!['Abordado', 'Abierto'].includes(estado)) err('estado inválido', 'estado');
  const n = await leer(ctx, id);
  if ((T(n, 'estado') ?? 'Abierto') === estado) return { id };   // otra persona ya lo dejó así: quién y cuándo se conservan
  await escribirPlano(ctx, LISTA, id, estado === 'Abordado' ? merge(n, { estado, por: await nombreDe(ctx), fAb: await ctx.hoy() }) : merge(n, { estado, por: '', fAb: null }));
  return { id };
}
export async function vistoNotas(ctx: Ctx, ids: any, visto: boolean): Promise<Obj> {
  if (!(await ctx.gobierna())) deny('las notas internas son del PMO');
  let k = 0; const quien = await nombreDe(ctx), hoy = await ctx.hoy();
  for (const id of isArr(ids) ? ids.map(String) : []) {
    const n = await leer(ctx, id);
    k++;
    if ((T(n, 'visto') === 'Si') === visto) continue;   // ya estaba así: se conserva quién la vio primero
    await escribirPlano(ctx, LISTA, id, merge(n, visto ? { visto: 'Si', vistoPor: quien, fVisto: hoy } : { visto: '', vistoPor: '', fVisto: null }));
  }
  return { n: k };
}
export async function eliminarNota(ctx: Ctx, id: string): Promise<Obj> {
  if (!(await ctx.gobierna())) deny('las notas internas son del PMO');
  const n = await leer(ctx, id);
  if (!(await puedeEditar(ctx, n))) deny('solo quien la escribió o el administrador puede eliminarla');
  await borrarFilaCmd(ctx, LISTA, id, false);
  return { id };
}

export const notas = {
  apih_nota_guardar: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, LISTA, a); return guardarNota(ctx, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_nota_estado: cmdEscritura(async (ctx, a) => estadoNota(ctx, String(a.p_id ?? ''), String(a.p_estado ?? ''))),
  apih_nota_visto: cmdEscritura(async (ctx, a) => vistoNotas(ctx, a.p_ids, a.p_visto !== false)),
  apih_nota_eliminar: cmdEscritura(async (ctx, a) => eliminarNota(ctx, String(a.p_id ?? ''))),
};
