/* Semántica de jsonb de PostgreSQL sobre objetos JS (el prototipo guarda `datos = 'p1.' + JSON`).
   Se conserva el comportamiento de los operadores ->>, ?, ||, - y #> para que las reglas portadas se lean igual que el original. */
export type J = any;
export type Obj = Record<string, any>;

export const isObj = (v: any): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isArr = (v: any): v is any[] => Array.isArray(v);
/** jsonb_typeof: undefined = NULL de SQL (clave ausente) */
export function jtype(v: any): 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null' | undefined {
  if (v === undefined) return undefined;
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  const t = typeof v;
  return t === 'object' ? 'object' : (t as 'string' | 'number' | 'boolean');
}
/** j ->> k  (texto; null si ausente o JSON null) */
export function T(j: any, k: string): string | null {
  if (!isObj(j)) return null;
  const v = j[k];
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
/** j ? k */
export const has = (j: any, k: string): boolean => isObj(j) && Object.prototype.hasOwnProperty.call(j, k);
/** j || o  (fusión superficial; un valor undefined no se escribe) */
export function merge(a: Obj | null | undefined, ...bs: Obj[]): Obj {
  const out: Obj = { ...(a ?? {}) };
  for (const b of bs) for (const [k, v] of Object.entries(b)) if (v !== undefined) out[k] = v;
  return out;
}
/** j - claves */
export function omit(j: Obj, ...ks: (string | string[])[]): Obj {
  const q = new Set(ks.flat());
  const o: Obj = {};
  for (const [k, v] of Object.entries(j)) if (!q.has(k)) o[k] = v;
  return o;
}
/** array jsonb o [] si no lo es */
export const arr = (v: any): any[] => (Array.isArray(v) ? v : []);
export const objOr = (v: any): Obj => (isObj(v) ? v : {});
/** coalesce(number del jsonb, d) — equivale a case when jsonb_typeof(x)='number' then x::numeric end */
export const numOr = (v: any, d: number | null = null): number | null => (typeof v === 'number' ? v : d);
/** igualdad estructural (IS NOT DISTINCT FROM sobre jsonb) */
export function jeq(a: any, b: any): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => jeq(x, b[i]));
  if (typeof a === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => has(b, k) && jeq(a[k], b[k]));
  }
  return false;
}
/** a IS DISTINCT FROM b para valores de texto/jsonb (NULL ≡ undefined ≡ null) */
export const distinct = (a: any, b: any): boolean => !jeq(a ?? undefined, b ?? undefined) && !(a == null && b == null);

/** PostgreSQL round(): mitades se alejan de cero */
export const rnd = (x: number): number => (x < 0 ? -Math.round(-x) : Math.round(x));
export const num = (j: any, k: string): number => {
  const v = isObj(j) ? j[k] : undefined;
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return 0;
};
/** nullif(btrim(coalesce(j->>k,'')),'') */
export const txt = (j: any, k: string): string | null => {
  const s = (T(j, k) ?? '').trim();
  return s === '' ? null : s;
};
export const norm = (t: string | null | undefined): string =>
  (t ?? '').trim().toLowerCase().replace(/[áàâ]/g, 'a').replace(/[éèê]/g, 'e').replace(/[íìî]/g, 'i').replace(/[óòô]/g, 'o').replace(/[úùûü]/g, 'u').replace(/ñ/g, 'n');
export const cut = (s: string | null | undefined, n: number): string => {
  const x = s ?? '';
  return [...x].length > n ? [...x].slice(0, n - 1).join('') + '…' : x;
};
/** valor «vacío» de la interfaz: null, "", 0, false */
export const vacio = (j: any, k: string): boolean => {
  const v = isObj(j) ? j[k] : undefined;
  return v === undefined || v === null || v === '' || v === 0 || v === false;
};
export const limpiar = (j: any, quitar: string[]): Obj => omit(objOr(j), quitar);
export const ISO_FECHA = /^\d{4}-\d{2}-\d{2}$/;

/** Error de negocio con el mismo contrato que `raise exception 'APIH: …'` (errcode + hint=campo) */
export class ApihError extends Error {
  constructor(public detalle: string, public code: string = '22023', public campo: string = '') {
    super('APIH: ' + detalle);
  }
  get status(): number {
    switch (this.code) {
      case '42501': return 403;
      case 'P0002': return 404;
      case '40001': return 409;
      case '23505': return 409;
      default: return 400;
    }
  }
}
export const err = (msg: string, campo?: string | null): never => { throw new ApihError(msg, '22023', campo ?? ''); };
export const deny = (msg: string, campo?: string): never => { throw new ApihError(msg, '42501', campo ?? ''); };
export const noExiste = (msg: string, campo?: string): never => { throw new ApihError(msg, 'P0002', campo ?? ''); };
