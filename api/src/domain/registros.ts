/* Acceso de la SPA a los registros (lo que en el prototipo era PostgREST + políticas de fila + vista registros_v). */
import { ApihError, T, isObj, omit, type Obj } from '../lib/j.js';
import { Ctx, jraw } from './ctx.js';
import { borrarFila, escribirFila } from './pipeline.js';
import type { Row } from '../store/types.js';

export interface FilaVista { lista: string; id: string; datos: string; actualizado: string; modificado_por: string | null; area: string | null; puede_editar: boolean }

/** registros_v: filas visibles, con los montos retirados a quien no los ve */
export async function listar(ctx: Ctx, lista: string, offset = 0, limit = 1000): Promise<FilaVista[]> {
  if ((await ctx.rol()) === null) return [];
  const claves = (await ctx.uow.meta()).claves_monto, ve = await ctx.veMontos();
  const out: FilaVista[] = [];
  for (const r of await ctx.uow.rows(lista)) {
    if (!(await ctx.ve(r))) continue;
    out.push(await vista(ctx, r, claves, ve));
  }
  return out.slice(offset, offset + limit);
}
/** montos escritos dentro del texto de la bitácora */
export const textoSinMontos = (t: string): string => t
  .replace(/(Presupuesto|Costo estimado): [^;]*/g, '$1: (reservado)')
  .replace(/(\[Misión del mes · Presupuesto\] (Consumido|Consumo confirmado sin cambios)).*$/s, '$1')
  .replace(/( presupuesto )-?[0-9][0-9.,]*/g, '$1(reservado)');
/** apih_datos_sin_montos: además de las claves de monto, la línea base anidada y el texto de la bitácora */
function sinMontos(lista: string, j: Obj): Obj {
  const o: Obj = { ...j }, sinPres = (b: any) => (isObj(b) ? omit(b, ['pres']) : b);
  if (isObj(o.base)) o.base = sinPres(o.base);
  if (Array.isArray(o.baseHist)) o.baseHist = o.baseHist.map(sinPres);
  if (lista === 'APIH_Bitacora' && typeof o.texto === 'string') o.texto = textoSinMontos(o.texto);
  return o;
}
async function vista(ctx: Ctx, r: Row, claves: string[], ve: boolean): Promise<FilaVista> {
  let datos = r.datos;
  if (!ve) {
    const j = jraw(r);
    if (isObj(j)) datos = 'p1.' + JSON.stringify(sinMontos(r.lista, omit(j, claves)));
    else if (Array.isArray(j)) datos = 'p1.' + JSON.stringify(j.filter(x => !(typeof x === 'string' && claves.includes(x))));
  }
  return { lista: r.lista, id: r.id, datos, actualizado: r.actualizado, modificado_por: r.modificado_por, area: r.area, puede_editar: (await ctx.escribe(r.lista, r.id, r.area)) && (await ctx.esDueno(r.lista, r.id, r.propietario)) };
}
/** Marca de cambios: última modificación visible y cantidad de filas (la SPA la sondea para saber si recargar) */
export async function stamp(ctx: Ctx): Promise<{ actualizado: string; n: number }> {
  if ((await ctx.rol()) === null) return { actualizado: '0', n: 0 };
  let max = '0', n = 0;
  for (const r of await ctx.uow.todas()) { if (!(await ctx.ve(r))) continue; n++; if (r.actualizado > max) max = r.actualizado; }
  return { actualizado: max, n };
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
/** Listas de dominio: solo se modifican mediante comandos (cada comando aplica las reglas del negocio y deja la bitácora). La escritura genérica queda para
 *  comentarios y roles; los ajustes (APIH_Config) pasan por apih_guardar_ajuste. Una única fuente: nadie puede saltarse una regla escribiendo la fila directamente. */
export const LISTAS_SOLO_COMANDO = new Set(['APIH_Proyectos', 'APIH_Propuestas', 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos', 'APIH_Comites', 'APIH_Documentos', 'APIH_Bitacora', 'APIH_Notas', 'APIH_Config']);
export function exigirGenerica(lista: string) { if (LISTAS_SOLO_COMANDO.has(lista)) throw new ApihError(`${lista} se modifica solo mediante comandos del servidor`, '42501'); }
export async function guardarLote(ctx: Ctx, items: EntradaLote[]): Promise<ResultadoLote[]> {
  const out: ResultadoLote[] = [];
  for (const it of items) {
    const mark = ctx.uow.mark();
    try {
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
      if (r) {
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
