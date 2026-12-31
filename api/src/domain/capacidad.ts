/* Capacidad efectiva de una persona: su máximo propio (cfg.capPers) o el general. La usan Capacidad, las reglas y el puntaje, en memoria y en SQL. */
import { norm, type Obj } from '../lib/j.js';

export function capacidadDe(nombre: string | null, capPers: Obj, general: number): number {
  for (const [k, v] of Object.entries(capPers)) if (norm(k) === norm(nombre)) { const x = typeof v === 'number' ? v : Number(v); return x && !isNaN(x) ? Math.round(x) : general; }
  return general;
}
