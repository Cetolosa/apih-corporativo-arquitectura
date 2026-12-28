/* Lectura «registros_v» para los cálculos: filas visibles para quien llama, con los montos ya retirados, ya como objetos. */
import { isObj, type Obj } from '../lib/j.js';
import { Ctx } from './ctx.js';
import { listar, visibles } from './registros.js';
import type { Row } from '../store/types.js';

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
/** Igual que `vis`, pero sobre filas ya leídas por código: mismos permisos y montos ocultos */
export async function regs(ctx: Ctx, l: string, filas: Row[]): Promise<Reg[]> {
  const out: Reg[] = [];
  for (const f of await visibles(ctx, filas)) {
    if (f.datos.slice(3, 4) !== '{') continue;
    let j: any; try { j = JSON.parse(f.datos.slice(3)); } catch { continue; }
    if (isObj(j)) out.push({ lista: l, id: f.id, j, area: f.area });
  }
  return out;
}
/** Sin repetidos y en el orden de `vis` */
export const porId = <V extends { id: string }>(v: V[]): V[] => [...new Map(v.map(r => [r.id, r])).values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
/** Un lector con la forma de `vis` sobre las listas ya reunidas */
export const lectorDeListas = (listas: Record<string, Reg[]>): typeof vis => async (_ctx, ...ls) => porId(ls.flatMap(l => listas[l] ?? []));
/** x IN (lista) con lógica de tres valores: NULL nunca pertenece */
export const en = (v: string | null, l: string[]): boolean => v !== null && l.includes(v);
/** x NOT IN (lista): con NULL el resultado es desconocido, es decir, falso */
export const noEn = (v: string | null, l: string[]): boolean => v !== null && !l.includes(v);
