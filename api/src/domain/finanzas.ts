/* H49 / I06: la única regla de indicadores financieros (espejo de apih_indicador en el Prototipo).
   Por moneda, sin convertir ni mezclar; cohorte con presupuesto > 0; sin denominador o sin dato = null («no disponible»). */
import { num, type Obj } from '../lib/j.js';
import { MONEDAS } from './resumen.js';

export interface Sumas { p: number; g: number; b: number }
export const monedaDe = (j: Obj): string => (MONEDAS.includes(j.moneda as string) ? j.moneda as string : 'CLP');

export function indicador(p: number, g: number | null, b: number | null): { pres: number; gas: number; ben: number; ejec: number | null; roi: number | null } {
  return { pres: p, gas: g ?? 0, ben: b ?? 0, ejec: p > 0 && g !== null ? g / p * 100 : null, roi: p > 0 && b !== null && b > 0 ? (b - p) / p * 100 : null };
}

const dato = (j: Obj, k: string): number | null => (j[k] === undefined || j[k] === null || j[k] === '' ? null : num(j, k));

/** indicadores de UNA iniciativa: un campo ausente no es un cero */
export function indicadoresIni(j: Obj): { roi: number | null; ejec: number | null; realPct: number | null } {
  const p = num(j, 'presupuesto'), b = num(j, 'beneficio'), real = dato(j, 'ahorroReal');
  return { roi: indicador(p, null, b).roi, ejec: indicador(p, dato(j, 'gastado'), null).ejec, realPct: b > 0 && real !== null ? real / b * 100 : null };
}

/** indicadores por moneda a partir de sumas ya restringidas a la cohorte (presupuesto > 0) */
export function porMoneda(sumas: Record<string, Sumas>): Obj {
  return Object.fromEntries(Object.entries(sumas).filter(([, s]) => s.p > 0).map(([m, s]) => [m, indicador(s.p, s.g, s.b)]));
}

/** lo mismo desde las iniciativas (ya sin canceladas) */
export function finanzasDe(lista: Obj[]): Obj {
  const sumas: Record<string, Sumas> = {};
  for (const j of lista) {
    const p = num(j, 'presupuesto');
    if (!(p > 0)) continue;
    const s = sumas[monedaDe(j)] ??= { p: 0, g: 0, b: 0 };
    s.p += p; s.g += num(j, 'gastado'); s.b += num(j, 'beneficio');
  }
  return porMoneda(sumas);
}

const GRUPOS = ['categoria', 'area', 'lider', 'fase', 'rag', 'prioridad', 'estado'];

export function finanzasConjunto(todas: Obj[], grupo: string, ve: boolean): Obj {
  const v = todas.filter(j => j.estado !== 'Cancelado');
  const suma = (l: Obj[], k: string, visible: boolean): Obj => {
    const m: Record<string, number> = {};
    for (const j of visible ? l : []) { const x = num(j, k); if (x) m[monedaDe(j)] = (m[monedaDe(j)] ?? 0) + x; }
    return m;
  };
  const fin = (l: Obj[]): Obj => (ve ? finanzasDe(l) : {});
  const conPres = (l: Obj[], m: string) => l.filter(j => monedaDe(j) === m && num(j, 'presupuesto') > 0).length;
  const total = fin(v);
  const grupos: Record<string, Obj> = {};
  if (GRUPOS.includes(grupo)) for (const g of new Set(v.map(j => String(j[grupo] ?? '')))) {
    const l = v.filter(j => String(j[grupo] ?? '') === g);
    grupos[g] = { pres: suma(l, 'presupuesto', ve), fin: fin(l) };
  }
  // terciles de beneficio y de saldo por ejecutar, dentro de cada moneda
  const resto = (j: Obj) => Math.max(0, num(j, 'presupuesto') - num(j, 'gastado'));
  const items: Obj = {};
  for (const m of new Set(todas.map(monedaDe))) {
    const l = todas.filter(j => monedaDe(j) === m), bs = l.map(j => num(j, 'beneficio')).sort((a, b) => a - b), rs = l.map(resto).sort((a, b) => a - b);
    const ter = (s: number[], x: number) => (x >= s[Math.floor(s.length * 2 / 3)]! ? 'Alto' : x >= s[Math.floor(s.length / 3)]! ? 'Medio' : 'Bajo');
    for (const j of l) items[j.id as string] = { ejec: ve ? indicadoresIni(j).ejec : null, impacto: ve ? ter(bs, num(j, 'beneficio')) : null, esfuerzo: ve ? ter(rs, resto(j)) : null };
  }
  return {
    montos: { pres: suma(v, 'presupuesto', ve), gas: suma(v, 'gastado', ve), beneficio: suma(v, 'beneficio', ve),
      fin: Object.fromEntries(Object.entries(total).map(([m, x]) => [m, { ...(x as Obj), n: conPres(v, m) }])) },
    grupos, items, n: v.length, conPresupuesto: ve ? v.filter(j => num(j, 'presupuesto') > 0).length : null,
  };
}
