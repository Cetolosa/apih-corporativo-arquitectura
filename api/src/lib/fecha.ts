/* Fechas civiles (AAAA-MM-DD) sin zona horaria: aritmética en días como `date` de PostgreSQL. */
export type Dia = number; // días desde 1970-01-01
const MS = 86400000;
export const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function dia(s: string): Dia {
  const [y, m, d] = s.slice(0, 10).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / MS);
}
export const iso = (d: Dia): string => new Date(d * MS).toISOString().slice(0, 10);
export const add = (s: string, n: number): string => iso(dia(s) + n);
/** `x::date` falla en PostgreSQL con fechas imposibles (31-feb): aquí se valida igual */
export function fechaValida(s: string): boolean {
  if (!ISO.test(s)) return false;
  const d = dia(s);
  return iso(d) === s;
}
export const hoyChile = (now: Date): string => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return p;
};
/** to_char(now() at time zone 'America/Santiago', 'HH24:MI') */
export const horaChile = (now: Date): string =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
export const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** apih_fmt_d: «28 oct 26» */
export function fmtD(d: string | null | undefined): string {
  if (!d || !ISO.test(d.slice(0, 10)) || !/^\d{4}-\d{2}-\d{2}/.test(d)) return '—';
  const x = d.slice(0, 10);
  return x.slice(8, 10) + ' ' + MESES[Number(x.slice(5, 7)) - 1] + ' ' + x.slice(2, 4);
}
/** apih_fd(date) */
export function fd(d: string | null | undefined): string {
  if (!d) return '—';
  const x = d.slice(0, 10);
  return String(Number(x.slice(8, 10))).padStart(2, '0') + ' ' + MESES[Number(x.slice(5, 7)) - 1] + ' ' + x.slice(2, 4);
}
/** apih_fmt_fecha: DD-MM-AAAA */
export const fmtFecha = (d: string | null | undefined): string => (d && ISO.test(d) ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : d ?? '');
/** apih_fzd(d text, hoy) */
export function fzd(d: string | null | undefined, hoy: string): string {
  if (d && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(8, 10) + '-' + d.slice(5, 7) + (d.slice(0, 4) !== hoy.slice(0, 4) ? '-' + d.slice(2, 4) : '');
  return '—';
}
/** apih_rel */
export function rel(d: string | null | undefined, hoy: string): string {
  if (!d) return '';
  const n = dia(d) - dia(hoy);
  if (n === 0) return 'hoy'; if (n === 1) return 'mañana'; if (n === -1) return 'ayer';
  return n > 0 ? `en ${n} d` : `hace ${-n} d`;
}
/** apih_fecha(j,k): date del campo si empieza como AAAA-MM-DD */
export function fechaDe(j: any, k: string): string | null {
  const v = j && typeof j === 'object' ? j[k] : undefined;
  if (v === undefined || v === null) return null;
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}
export function fmtN(n: number | null | undefined): string {
  const v = Math.round(Math.abs(n ?? 0)); // abs(round()) en PG: mitades fuera de cero; aquí valores enteros en la práctica
  return ((n ?? 0) < 0 ? '-' : '') + String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
export const pct = (n: number | null | undefined): string => Math.round(n ?? 0) + '%';
