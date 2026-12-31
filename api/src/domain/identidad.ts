/* Identidad de negocio de lo que se importa (I03). Solo identidad exacta normalizada (mayúsculas, tildes y espacios de borde):
 * lo parecido no se deduplica. El alta manual por formulario no usa estas reglas.
 *   iniciativa: título · hito: iniciativa + nombre + fase · riesgo: iniciativa + descripción (no cerrados) · subfase: iniciativa + fase + nombre */
import { T, norm, type Obj } from '../lib/j.js';
import { Ctx, jd } from './ctx.js';

export const claveHito = (nombre: unknown, fase: unknown): string => `${norm(String(nombre ?? ''))}|${String(fase ?? '')}`;

const de = async (ctx: Ctx, lista: string, ini: string): Promise<Obj[]> =>
  (await ctx.uow.rows(lista)).map(r => jd(r)).filter((x): x is Obj => !!x && T(x, 'ini') === ini);

/** sin fase en la fila, cualquier fase del mismo nombre cuenta (la fila es ambigua: se informa, no se duplica) */
export async function hitoRepetido(ctx: Ctx, ini: string, nombre: unknown, fase: unknown): Promise<boolean> {
  if (typeof nombre !== 'string' || !norm(nombre)) return false;
  return (await de(ctx, 'APIH_Hitos', ini)).some(y => norm(T(y, 'nombre')) === norm(nombre) && (!fase || y.fase === fase));
}

export async function riesgoRepetido(ctx: Ctx, ini: string, desc: unknown): Promise<boolean> {
  if (typeof desc !== 'string' || !norm(desc)) return false;
  return (await de(ctx, 'APIH_Riesgos', ini)).some(y => T(y, 'estado') !== 'Cerrado' && norm(T(y, 'desc')) === norm(desc));
}
