/* Lectura «registros_v» para los cálculos: filas visibles para quien llama, con los montos ya retirados, ya como objetos. */
import { isObj, type Obj } from '../lib/j.js';
import { Ctx } from './ctx.js';
import { listar } from './registros.js';

export interface Reg { lista: string; id: string; j: Obj; area: string | null }

/** Filas de las listas dadas cuyo contenido es un objeto, ordenadas por id */
export async function vis(ctx: Ctx, ...listas: string[]): Promise<Reg[]> {
  const out: Reg[] = [];
  for (const l of listas) {
    for (const f of await listar(ctx, l, 0, 1_000_000)) {
      if (f.datos.slice(3, 4) !== '{') continue;
      let j: any; try { j = JSON.parse(f.datos.slice(3)); } catch { continue; }
      if (isObj(j)) out.push({ lista: l, id: f.id, j, area: f.area });
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
/** x IN (lista) con lógica de tres valores: NULL nunca pertenece */
export const en = (v: string | null, l: string[]): boolean => v !== null && l.includes(v);
/** x NOT IN (lista): con NULL el resultado es desconocido, es decir, falso */
export const noEn = (v: string | null, l: string[]): boolean => v !== null && !l.includes(v);
