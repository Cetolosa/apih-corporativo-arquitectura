/* Registros por código (docs/contrato-lectura.md): lo que una pantalla cita (decisiones de un acta, iniciativas de una agenda)
 * sin cargar las listas completas. Acotado a 200 códigos por llamada. */
import { ApihError, isArr, isObj, type Obj } from '../lib/j.js';
import type { Ctx } from '../domain/ctx.js';
import { porCodigo, visibles, type FilaVista } from '../domain/registros.js';
import { cmdLectura } from './tipos.js';

export const MAX_CODIGOS = 200;
const LISTAS = new Set(['APIH_Proyectos', 'APIH_Propuestas', 'APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos', 'APIH_Bitacora']);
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
    if (isObj(registro)) filas.push({ id: r.id, lista: l, registro, puedeEditar: r.puede_editar, actualizado: r.actualizado });
  }
  filas.sort((x, y) => (String(x.id) < String(y.id) ? -1 : String(x.id) > String(y.id) ? 1 : 0));
  return { filas, cursor: null };
}

const HIJAS = ['APIH_Hitos', 'APIH_Riesgos', 'APIH_Decisiones', 'APIH_Cambios', 'APIH_Compromisos', 'APIH_Bitacora'];
export const BITACORA_FICHA = 25;   // las que muestra el panel

const objeto = (r: FilaVista): Obj | null => { try { const j: unknown = JSON.parse(r.datos.slice(3)); return isObj(j) ? j : null; } catch { return null; } };
const fila = (lista: string, r: FilaVista, registro: Obj): Obj => ({ id: r.id, lista, registro, puedeEditar: r.puede_editar });

/** Lo que panel y ficha muestran de UNA iniciativa: ella, lo que cuelga de ella y aquellas de las que depende. Si no es visible, nada. */
export async function listaFicha(ctx: Ctx, a: Obj): Promise<Obj> {
  const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
  if (isArr(f.inis)) return hijasDe(ctx, textos(f.inis), textos([f.desde])[0]);
  const id = textos([f.ini])[0];
  if (!id) throw new ApihError('falta la iniciativa', '22023');
  const filas: Obj[] = [], deps: string[] = [];
  for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) for (const r of await porCodigo(ctx, l, [id])) {
    const j = objeto(r); if (!j) continue;
    filas.push(fila(l, r, j)); deps.push(...textos(j.deps).filter(d => d !== id));
  }
  if (!filas.length) return { filas, cursor: null };
  for (const l of HIJAS) {
    const hijas = await visibles(ctx, await ctx.uow.rowsDe1(l, id));
    let conDatos = hijas.map(r => ({ r, j: objeto(r) })).filter((x): x is { r: FilaVista; j: Obj } => x.j !== null);
    if (l === 'APIH_Bitacora') conDatos = conDatos.sort((x, y) => (String(x.j.ts) < String(y.j.ts) ? 1 : -1)).slice(0, BITACORA_FICHA);
    for (const x of conDatos) filas.push(fila(l, x.r, x.j));
  }
  for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) for (const r of await porCodigo(ctx, l, deps.slice(0, MAX_CODIGOS))) {
    const j = objeto(r); if (j) filas.push(fila(l, r, j));
  }
  return { filas, cursor: null };
}

export const MAX_INICIATIVAS = 50;
/** Lo que cuelga de varias iniciativas (Mi cocina: las propias), y su bitácora solo desde `desde`; sin la iniciativa misma. Las que no se ven no aportan nada. */
async function hijasDe(ctx: Ctx, inis: string[], desde?: string): Promise<Obj> {
  if (inis.length > MAX_INICIATIVAS) throw new ApihError(`se admiten hasta ${MAX_INICIATIVAS} iniciativas por llamada`, '22023');
  const vistas = new Set<string>();
  for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) for (const r of await porCodigo(ctx, l, inis)) vistas.add(String(r.id));
  const filas: Obj[] = [];
  for (const id of inis) if (vistas.has(id)) for (const l of HIJAS) {
    if (l === 'APIH_Bitacora' && !desde) continue;
    for (const r of await visibles(ctx, await ctx.uow.rowsDe1(l, id))) { const j = objeto(r); if (j && (l !== 'APIH_Bitacora' || String(j.ts) >= desde!)) filas.push(fila(l, r, j)); }
  }
  return { filas, cursor: null };
}

export const registrosCmd = { apih_lista_registros: cmdLectura(listaRegistros), apih_lista_ficha: cmdLectura(listaFicha) };
