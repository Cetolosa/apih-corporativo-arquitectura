/* 02b-hoja-ruta-datos — lo que comparten la pantalla «Hoja de ruta» y su lámina: niveles de atención, columnas y qué iniciativas entran. */
import { St, esSB } from './01-nucleo.js';

const ATENCION_DEF = [{ n: 'Urgencia actual', c: '#FCE4E8' }, { n: 'En seguimiento prioritario', c: '#FFE9B0' }];   // misma lista por defecto que apih_atenciones()
export const atenciones = () => (St.cfg && Array.isArray(St.cfg.atencion) && St.cfg.atencion.length ? St.cfg.atencion : ATENCION_DEF);
export const atencionDe = i => atenciones().find(a => a.n === i.atencion) || null;
/* columnas de la lámina: clave, título, largo que cabe (recomendado; el servidor admite hasta 300) */
export const HR_COLS = [['nombre', 'Proyecto', 40], ['desc', 'Descripción corta', 90], ['foco', 'Foco TI', 110], ['avance', 'Avance', 65], ['hito', 'Próximo hito', 65], ['riesgo', 'Riesgo', 65]];
export const HR_ETAPAS = [['actual', 'En ejecución', '#003E6B', '#FFFFFF'], ['siguiente', 'Etapa siguiente', '#007E87', '#FFFFFF'], ['inicio', 'Inicio / discovery', '#9CCBEB', '#003E6B'],
  ['diseno', 'Diseño y construcción', '#41B6E6', '#003E6B'], ['hito', 'Puesta en marcha', '#EB0029', '#FFFFFF']];
export const rutaDe = i => { const r = (i && i.ruta) || {}; return { gen: r.gen || {}, fin: r.fin || {}, nuevo: r.nuevo || [], genFecha: r.genFecha || '' }; };
export const hrVigente = i => !esSB(i) && !['Cancelado', 'Rechazada', 'Aprobada'].includes(i.estado);
/* primero el orden elegido a mano (cfg.hrOrden); el resto, por nivel de atención (las sin nivel al final) */
export function hrOrdenar(L) {
  const mano = new Map(((St.cfg && St.cfg.hrOrden) || []).map((id, n) => [id, n]));
  const pos = i => (mano.has(i.id) ? mano.get(i.id) : mano.size);
  const nivel = i => { const k = atenciones().findIndex(a => a.n === i.atencion); return k < 0 ? 99 : k; };
  return L.sort((a, b) => pos(a) - pos(b) || nivel(a) - nivel(b) || (a.id < b.id ? -1 : 1));
}
export const hrLista = () => hrOrdenar(St.ini.filter(i => i.prioritaria && hrVigente(i)));
/* meses 'AAAA-MM' desde el mes de «ref» */
export function hrMeses(ref, n = 7) {
  let y = +ref.slice(0, 4), m = +ref.slice(5, 7); const out = [];
  for (let k = 0; k < n; k++) { out.push(y + '-' + String(m).padStart(2, '0')); if (++m > 12) { m = 1; y++; } }
  return out;
}
export const hrMesTx = ym => ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'][+ym.slice(5, 7) - 1] + ' ' + ym.slice(2, 4);
