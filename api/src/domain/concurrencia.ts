/* Edición concurrente: la pantalla envía en p_antes cómo estaba cada dato cambiado al abrir el formulario.
   Si el dato guardado ya no es ese (ni el que se quiere dejar), otra persona lo cambió: conflicto, sin sobrescribir. */
import { ApihError, T, isArr, isObj, type Obj } from '../lib/j.js';
import { areas, jd, type Ctx } from './ctx.js';

const MONTOS = ['presupuesto', 'gastado', 'beneficio', 'ahorroReal'];
const norma = (v: any): string => {
  if (v === undefined || v === null || v === '' || v === false || (isArr(v) && v.length === 0)) return '';
  if (typeof v === 'string') return v.replace(/\r\n/g, '\n').trim();
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
};
const conjunto = (v: any): string => (isArr(v) ? v.map(x => String(x).trim()).filter(x => x !== '').sort().join(',') : '');

/* el servidor no guarda estos datos cuando quedan vacíos: si faltan, es que alguien los borró */
const OMITIDOS = ['desc', 'peso', 'subfase', 'ini', 'comite'];

/** Conflicto si `j` (lo guardado) ya no tiene en algún dato de `datos` el valor de `antes` ni el que se quiere dejar */
export function compararConAntes(j: Obj, antes: Obj, datos: Obj, montos = true): void {
  for (const k of Object.keys(datos)) {
    if (!Object.hasOwn(antes, k) || (MONTOS.includes(k) && !montos)) continue;
    let actual: string, previo: string, nuevo: string;
    if (k === 'areaArr') [actual, previo, nuevo] = [conjunto(areas(T(j, 'area'))), conjunto(antes[k]), conjunto(datos[k])];
    else if (Object.hasOwn(j, k) || OMITIDOS.includes(k)) [actual, previo, nuevo] = [norma(j[k]), norma(antes[k]), norma(datos[k])];
    else continue;
    if (actual !== previo && actual !== nuevo) conflicto(k);
  }
}

/* como `norma`, pero sin depender del orden de las claves */
export const canon = (v: any): string => norma(isArr(v) ? (v.length ? v.map(canon) : '') : isObj(v) ? Object.keys(v).sort().map(k => [k, canon(v[k])]) : v);
/** Conflicto si lo guardado ya no es lo que la persona veía (`previo`) ni lo que quiere dejar (`nuevo`) */
export function exigirSinCambios(actual: any, previo: any, nuevo: any, campo: string): void {
  const a = canon(actual);
  if (a !== canon(previo) && a !== canon(nuevo)) conflicto(campo);
}
export function conflicto(campo: string): never {
  throw new ApihError(`otra persona cambió «${campo}» mientras editabas: cierra, revisa el valor actual y vuelve a guardar`, '40001', campo);
}

export async function sinCambiosAjenos(ctx: Ctx, lista: string | null, args: Obj): Promise<void> {
  const { p_id: id, p_antes: antes, p_datos: datos } = args;
  if (typeof id !== 'string' || !isObj(antes) || !isObj(datos)) return;
  const row = lista === null ? await ctx.ini(id) : await ctx.uow.row(lista, id);
  if (!row || !(await ctx.ve(row))) return;   // quien no ve el registro no puede sondear sus valores
  compararConAntes(jd(row) ?? {}, antes, datos, await ctx.veMontos());
}
