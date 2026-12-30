/* Acceso de la SPA a los registros (lo que en el prototipo era PostgREST + políticas de fila + vista registros_v). */
import { ApihError, T, isObj, omit, type Obj } from '../lib/j.js';
import { Ctx, jraw } from './ctx.js';
import { borrarFila, escribirFila } from './pipeline.js';
import type { Row } from '../store/types.js';
import { textoSinMontos } from './montos.js';
export { textoSinMontos };

export interface FilaVista { lista: string; id: string; datos: string; actualizado: string; modificado_por: string | null; area: string | null; puede_editar: boolean }

const TOPE_PAGINA = 1000;
/** registros_v: filas visibles, con los montos retirados a quien no los ve */
export async function listar(ctx: Ctx, lista: string, offset = 0, limit = 1000): Promise<FilaVista[]> {
  if ((await ctx.rol()) === null) return [];
  const claves = (await ctx.uow.meta()).claves_monto, ve = await ctx.veMontos();
  const out: FilaVista[] = [];
  const agregar = async (r: Row) => out.push(await vista(ctx, r, claves, ve));
  if (limit > TOPE_PAGINA) {   // quien pide la lista entera la lee de una vez
    let visibles = 0;
    for (const r of await ctx.uow.rows(lista)) {
      if (out.length >= limit) break;
      if ((await ctx.ve(r)) && visibles++ >= offset) await agregar(r);
    }
    return out;
  }
  // Una página: el orden y la visibilidad se resuelven sin `datos`, que se leen solo para las filas que salen.
  const orden = await ctx.uow.claves(lista);
  let i = 0, saltar = offset;
  while (out.length < limit && i < orden.length) {
    const ids: string[] = [];
    for (; ids.length < limit - out.length && i < orden.length; i++) {
      if (!(await ctx.ve(orden[i]))) continue;
      if (saltar > 0) saltar--; else ids.push(orden[i].id);
    }
    if (!ids.length) break;
    // otra consulta: si entre ambas una fila se borró o dejó de ser visible, se completa con las siguientes
    const filas = new Map((await ctx.uow.porIds(lista, ids)).map(r => [r.id, r]));
    for (const id of ids) { const r = filas.get(id); if (r && (await ctx.ve(r))) await agregar(r); }
  }
  return out;
}
/** registros_v de unos pocos códigos: mismas reglas de fila y de montos que la lista completa */
export async function porCodigo(ctx: Ctx, lista: string, ids: string[]): Promise<FilaVista[]> {
  if ((await ctx.rol()) === null || !ids.length) return [];
  const claves = (await ctx.uow.meta()).claves_monto, ve = await ctx.veMontos();
  const out: FilaVista[] = [];
  for (const r of await ctx.uow.porIds(lista, ids)) if (await ctx.ve(r)) out.push(await vista(ctx, r, claves, ve));
  return out;
}
/** registros_v de filas ya leídas (las que cuelgan de una iniciativa) */
export async function visibles(ctx: Ctx, rows: Row[]): Promise<FilaVista[]> {
  if ((await ctx.rol()) === null || !rows.length) return [];
  const claves = (await ctx.uow.meta()).claves_monto, ve = await ctx.veMontos();
  const out: FilaVista[] = [];
  for (const r of rows) if (await ctx.ve(r)) out.push(await vista(ctx, r, claves, ve));
  return out;
}
/** apih_datos_sin_montos: además de las claves de monto, la línea base anidada y el texto de la bitácora */
export function sinMontos(lista: string, j: Obj, claves: string[] = []): Obj {
  const o: Obj = { ...omit(j, claves) }, sinPres = (b: any) => (isObj(b) ? omit(b, ['pres']) : b);
  if (isObj(o.base)) o.base = sinPres(o.base);
  if (Array.isArray(o.baseHist)) o.baseHist = o.baseHist.map(sinPres);
  if (lista === 'APIH_Bitacora' && typeof o.texto === 'string') o.texto = textoSinMontos(o.texto);
  return o;
}
async function vista(ctx: Ctx, r: Row, claves: string[], ve: boolean): Promise<FilaVista> {
  let datos = r.datos;
  if (!ve) {
    const j = jraw(r);
    if (isObj(j)) datos = 'p1.' + JSON.stringify(sinMontos(r.lista, j, claves));
    else if (Array.isArray(j)) datos = 'p1.' + JSON.stringify(j.filter(x => !(typeof x === 'string' && claves.includes(x))));
  }
  return { lista: r.lista, id: r.id, datos, actualizado: r.actualizado, modificado_por: r.modificado_por, area: r.area, puede_editar: (await ctx.escribe(r.lista, r.id, r.area)) && (await ctx.esDueno(r.lista, r.id, r.propietario)) };
}
/** Marca de cambios: número de la última entrada de auditoría y, en n, el contador de escrituras hechas fuera de la API. No recorre los registros. */
export async function stamp(ctx: Ctx): Promise<{ actualizado: string; n: number }> {
  if ((await ctx.rol()) === null) return { actualizado: '0', n: 0 };
  return { actualizado: String(await ctx.uow.backend.marca()), n: (await ctx.uow.backend.externos?.()) ?? 0 };
}

const RELEIBLES = new Set(['APIH_Proyectos', 'APIH_Propuestas', 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos', 'APIH_Bitacora']);
export const MAX_CAMBIOS = 100;
const MAX_ENTRADAS = 300;
/** Qué registros releer para ponerse al día desde una marca. cambios = null: no se puede asegurar releyendo registros sueltos (configuración, comités, usuarios,
 *  una iniciativa que cambió de área, o demasiados cambios) y la pantalla relee todo. */
export async function cambiosDesde(ctx: Ctx, desde: number): Promise<{ actualizado: string; cambios: [string, string][] | null }> {
  if ((await ctx.rol()) === null) return { actualizado: '0', cambios: null };
  const marca = await ctx.uow.backend.marca(), actualizado = String(marca), todo = { actualizado, cambios: null };
  if (!Number.isInteger(desde) || desde < 0 || desde > marca) return todo;
  const entradas = await ctx.uow.backend.auditoriaDesde(desde, MAX_ENTRADAS + 1);
  if (entradas.length > MAX_ENTRADAS) return todo;
  const cambios = new Map<string, [string, string]>();
  for (const e of entradas) {
    const lista = e.lista ?? '', id = e.id_registro ?? '';
    if (lista === 'APIH_Config' && !(await ctx.leeConfig(lista, id))) continue;   // preferencias de otra persona
    if (!RELEIBLES.has(lista)) return todo;
    if ((lista === 'APIH_Proyectos' || lista === 'APIH_Propuestas') && e.campos?.includes('area')) return todo;   // cambia quién ve lo suyo
    const r = await ctx.uow.row(lista, id);
    if (r ? await ctx.ve(r) : await ctx.veArea(e.area)) cambios.set(lista + '|' + id, [lista, id]);
  }
  return cambios.size > MAX_CAMBIOS ? todo : { actualizado, cambios: [...cambios.values()] };
}

export interface EntradaLote { lista: string; id: string; datos: string; /** versión leída; con ella la escritura es condicional */ version?: string | null; /** 'alta': el id no debe existir */ modo?: 'alta' | 'upsert' | 'cambio' }
export interface ResultadoLote { lista: string; id: string; ok: boolean; actualizado?: string; status?: number; error?: string; campo?: string; conflicto?: boolean; permiso?: boolean }

/** Políticas reg_insertar / reg_cambiar: quién puede crear o cambiar una fila */
async function puedeInsertar(ctx: Ctx, lista: string, id: string, j: Obj): Promise<boolean> {
  if ((await ctx.rol()) === null) return false;
  const area = await ctx.areaDe(lista, j);
  if (lista === 'APIH_Notas' && (await ctx.veArea(area))) return true;
  return ctx.escribe(lista, id, area);
}
/** Catálogo cerrado de la escritura genérica, por nombre exacto: la base compara sin mayúsculas ni espacios finales, así que una lista de exclusión se salta con
 *  «APIH_proyectos». Todo lo demás solo cambia mediante comandos (cada comando aplica las reglas del negocio y deja la bitácora). */
export const LISTAS_GENERICAS: ReadonlySet<string> = new Set(['APIH_Roles']);
export function exigirGenerica(lista: string) { if (!LISTAS_GENERICAS.has(lista)) throw new ApihError(`${lista} se modifica solo mediante comandos del servidor`, '42501'); }
/** id de la vía genérica: sin espacios al borde ni caracteres que la base podría igualar a otros (anchos, «ß», «æ») */
export function exigirId(id: string) {
  if (!/^[\x20-\x7E\u00C0-\u00C5\u00C7-\u00DE\u00E0-\u00E5\u00E7-\u00FF]{1,100}$/.test(id) || id !== id.trim()) throw new ApihError('id de registro no válido', '22023', 'id');
}
export async function guardarLote(ctx: Ctx, items: EntradaLote[]): Promise<ResultadoLote[]> {
  const out: ResultadoLote[] = [];
  for (const it of items) {
    const mark = ctx.uow.mark();
    try {
      // memoria y SQL deben coincidir: dos ids que solo difieren en mayúsculas son el mismo registro para la base
      if (LISTAS_GENERICAS.has(it.lista)) {
        const igual = it.id.toLowerCase();
        if ((await ctx.uow.rows(it.lista)).some(r => r.id !== it.id && r.id.toLowerCase() === igual)) throw Object.assign(new ApihError(`El id «${it.id}» ya existe con otras mayúsculas`, '23505'), { conflicto: true });
      }
      const prev = await ctx.uow.row(it.lista, it.id);
      let jn: any; try { jn = JSON.parse(it.datos.slice(3)); } catch { throw new ApihError(`JSON inválido en ${it.lista}/${it.id}`, '22023'); }
      const jObj = isObj(jn) ? jn : {};
      if (!prev) {
        if (it.version) throw Object.assign(new ApihError(`«${it.id}» fue modificado por otra persona`, '40001'), { conflicto: true });
        if (!(await puedeInsertar(ctx, it.lista, it.id, jObj))) throw new ApihError(`sin permiso para crear en ${it.lista}`, '42501');
      } else {
        if (it.modo === 'alta') throw Object.assign(new ApihError(`El id «${it.id}» ya fue usado por otra persona`, '23505'), { conflicto: true });
        if (it.version && prev.actualizado !== it.version) throw Object.assign(new ApihError(`«${it.id}» fue modificado por otra persona`, '40001'), { conflicto: true });
        if (!(await ctx.ve(prev)) || !(await ctx.escribe(prev.lista, prev.id, prev.area)) || !(await ctx.esDueno(prev.lista, prev.id, prev.propietario)))
          throw new ApihError('sin permiso para modificar este registro', '42501');
        if (!(await ctx.escribe(it.lista, it.id, await ctx.areaDe(it.lista, jObj)))) throw new ApihError('sin permiso para mover el registro a esa área', '42501');
      }
      const { row } = await escribirFila(ctx, it.lista, it.id, it.datos);
      out.push({ lista: it.lista, id: it.id, ok: true, actualizado: row.actualizado });
    } catch (e) {
      ctx.uow.rollback(mark); ctx.invalidarCfg();
      if (!(e instanceof ApihError)) throw e;
      out.push({ lista: it.lista, id: it.id, ok: false, status: e.status, error: e.detalle, campo: e.campo || undefined, conflicto: (e as any).conflicto || undefined, permiso: e.code === '42501' || undefined });
    }
  }
  return out;
}
/** Política reg_borrar */
export async function borrarLote(ctx: Ctx, lista: string, ids: string[]): Promise<ResultadoLote[]> {
  const out: ResultadoLote[] = [];
  for (const id of ids) {
    const mark = ctx.uow.mark();
    try {
      const r = await ctx.uow.row(lista, id);
      if (r && r.id === id) {   // la base iguala mayúsculas; borrar exige el id exacto
        if (!(await ctx.ve(r)) || !(await ctx.escribe(r.lista, r.id, r.area)) || !(await ctx.esDueno(r.lista, r.id, r.propietario))) throw new ApihError('sin permiso para eliminar este registro', '42501');
        await borrarFila(ctx, lista, id);
      }
      out.push({ lista, id, ok: true });
    } catch (e) {
      ctx.uow.rollback(mark); ctx.invalidarCfg();
      if (!(e instanceof ApihError)) throw e;
      out.push({ lista, id, ok: false, status: e.status, error: e.detalle, permiso: e.code === '42501' || undefined });
    }
  }
  return out;
}
export { T };
