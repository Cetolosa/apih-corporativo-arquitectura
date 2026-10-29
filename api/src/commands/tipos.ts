import type { Ctx } from '../domain/ctx.js';
import type { Obj } from '../lib/j.js';
/** Un comando del servidor: recibe los argumentos con los mismos nombres que la función `apih_*` original (p_id, p_datos…) */
export type Comando = (ctx: Ctx, args: Obj) => Promise<any>;
export interface Def { run: Comando; /** escribe datos (toma el bloqueo de escritura) */ escribe: boolean }
export const cmdLectura = (run: Comando): Def => ({ run, escribe: false });
export const cmdEscritura = (run: Comando): Def => ({ run, escribe: true });
export const bool = (v: any, d = false): boolean => (v === undefined || v === null ? d : v === true || v === 'true' || v === 't');
export const strOrNull = (v: any): string | null => (v === undefined || v === null ? null : String(v));
