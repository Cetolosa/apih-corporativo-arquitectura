/* Registros por código (docs/contrato-lectura.md): lo que una pantalla cita (decisiones de un acta, iniciativas de una agenda)
 * sin cargar las listas completas. Acotado a 200 códigos por llamada. */
import { ApihError, isArr, isObj, type Obj } from '../lib/j.js';
import type { Ctx } from '../domain/ctx.js';
import { porCodigo } from '../domain/registros.js';
import { cmdLectura } from './tipos.js';

export const MAX_CODIGOS = 200;
const LISTAS = new Set(['APIH_Proyectos', 'APIH_Propuestas', 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos']);
const textos = (v: unknown): string[] => (isArr(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== '' && x.length <= 100))] : []);

export async function listaRegistros(ctx: Ctx, a: Obj): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  const listas = textos(f.listas), ids = textos(f.ids);
  if (!listas.length || listas.some(l => !LISTAS.has(l))) throw new ApihError('lista no admitida', '22023');
  if (ids.length > MAX_CODIGOS) throw new ApihError(`se admiten hasta ${MAX_CODIGOS} códigos por llamada`, '22023');
  const filas: Obj[] = [];
  for (const l of listas) for (const r of await porCodigo(ctx, l, ids)) {
    let registro: unknown;
    try { registro = JSON.parse(r.datos.slice(3)); } catch { continue; }
    if (isObj(registro)) filas.push({ id: r.id, lista: l, registro, puedeEditar: r.puede_editar });
  }
  filas.sort((x, y) => (String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0));
  return { filas, cursor: null };
}

export const registrosCmd = { apih_lista_registros: cmdLectura(listaRegistros) };
