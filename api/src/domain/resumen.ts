/* Resumen guardado de una iniciativa (V019): las cifras de la tabla que solo cambian al guardar. La desviación depende además del día:
 * se guarda el fin proyectado sin «hoy» (`fc`, `sube`) y la consulta la completa. Mismas reglas que apih_calculos_base. */
import { T, num, has, isObj, rnd, vacio, type Obj } from '../lib/j.js';
import { fechaDe, fechaValida } from '../lib/fecha.js';
import { Ctx, jd } from './ctx.js';
import { avanceCalc, avanceFase, hitosDe } from './plan.js';
import { UnitOfWork, relojReal } from '../store/uow.js';
import type { Backend, Cambio, Resumen } from '../store/types.js';

export const CATALOGO: Record<'fase' | 'estado' | 'rag' | 'prio', string[]> = {
  fase: ['Recepción', 'Evaluación', 'Caso de Negocio', 'Aprobación', 'Planificación', 'Ejecución', 'Transición', 'Cierre'],
  estado: ['En curso', 'Pausado', 'Stand By', 'Finalizado', 'Cancelado', 'Vigente', 'En espera', 'Stand By', 'Aprobada', 'Rechazada', 'Retirada'],
  rag: ['Verde', 'Ámbar', 'Rojo'], prio: ['Alta', 'Media', 'Baja'],
};
export const MONEDAS = ['CLP', 'USD', 'UF'];
const monedaResumen = (j: Obj): string => (MONEDAS.includes(T(j, 'moneda') ?? '') ? T(j, 'moneda')! : 'CLP');
export const esPropuesta = (lista: string, j: Obj): boolean => lista === 'APIH_Propuestas' || T(j, 'tipo') === 'Propuesta';
export const estaHecha = (prop: boolean, estado: string): boolean => (prop ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado']).includes(estado);
const fecha = (s: string | null): string | null => (s && fechaValida(s) ? s : null);
/** Desde cuándo se cuenta la antigüedad del avance: el último informe (`ultimoInforme`, que solo pone apih_actualizacion_semanal);
 *  sin ningún informe, la creación de la iniciativa (o su inicio real). Editar la ficha no la mueve. */
export const referenciaAvance = (j: Obj): string | null => fecha(fechaDe(j, 'ultimoInforme') ?? fechaDe(j, 'creada') ?? fechaDe(j, 'inicioReal'));

export async function resumenDe(ctx: Ctx, lista: string, j: Obj, id: string): Promise<Resumen> {
  const t = (k: string): string => T(j, k) ?? '';
  const prop = esPropuesta(lista, j), estado = t('estado'), hecho = estaHecha(prop, estado);
  const enFases = (await ctx.fases(false)).filter(f => f !== 'Cierre').includes(t('fase'));
  const hs = (await hitosDe(ctx, id)).filter(isObj);
  const pendientes = hs.filter(h => T(h, 'completado') !== 'true');
  const prox = pendientes.filter(h => T(h, 'fecha')).sort((x, y) => (String(x.fecha) < String(y.fecha) ? -1 : String(x.fecha) > String(y.fecha) ? 1 : String(x.id) < String(y.id) ? -1 : 1))[0];
  const finPlan = fechaDe(j, 'finPlan');
  let fc: string | null;
  if (estado === 'Finalizado') fc = fechaDe(j, 'finReal') ?? fechaDe(j, 'finEst') ?? finPlan;
  else {
    fc = (has(j, 'finEst') && t('finEst') !== '' ? fechaDe(j, 'finEst') : null) ?? finPlan;
    const ultimo = pendientes.reduce<string | null>((m, h) => { const f = fechaDe(h, 'fecha'); return f !== null && (m === null || f > m) ? f : m; }, null);
    if (ultimo !== null && enFases && (fc === null || ultimo > fc)) fc = ultimo;
  }
  const manual = !prop && typeof j.avanceManual === 'number' ? Math.max(0, Math.min(100, Math.round(j.avanceManual))) : null;
  const avance = prop ? num(j, 'avance') : estado === 'Finalizado' ? 100 : manual ?? (await avanceCalc(ctx, j, id));
  const pr = (await ctx.fases(prop)).includes(t('fase')) ? await avanceFase(ctx, j, id, t('fase')) : null;
  const listos = hs.length - pendientes.length;
  const n = (k: keyof typeof CATALOGO, campo: string): number => CATALOGO[k].indexOf(t(campo));
  return {
    lista, titulo_orden: t('titulo').toLowerCase().slice(0, 400).trimEnd(), lider: t('lider').slice(0, 200), tini: t('tipoIni').slice(0, 200), fase: t('fase').slice(0, 100),
    estado: estado.slice(0, 40), rag: t('rag').slice(0, 40), prioridad: t('prioridad').slice(0, 40), fase_n: n('fase', 'fase'), estado_n: n('estado', 'estado'), rag_n: n('rag', 'rag'), prio_n: n('prio', 'prioridad'),
    es_prop: prop, hecho, avance, afase: pr !== null ? rnd(pr * 100) : Math.round(avance), listos, total_hitos: hs.length, hitos_r: hs.length ? listos / hs.length : -1,
    prox_id: prox ? String(prox.id ?? '') : null, prox_nombre: prox ? String(prox.nombre ?? '').slice(0, 400) : null, prox_fecha: prox ? String(prox.fecha).slice(0, 40) : null,
    fc: fecha(fc), sube: estado !== 'Finalizado' && !hecho && estado !== 'Stand By' && enFases && num(j, 'avance') < 100, fin_plan: fecha(finPlan),
    inicio: t('inicioPlan').slice(0, 40), fin: t('finPlan').slice(0, 40), presupuesto: num(j, 'presupuesto'), gastado: num(j, 'gastado'),
    prioritaria: j.prioritaria === true, atencion: t('atencion').slice(0, 200),
    cap_ini: fecha(fechaDe(j, 'inicioPlan') ?? fechaDe(j, 'inicioReal') ?? fechaDe(j, 'creada')),
    pun_base: puntajeBase(j),
    ...lineaBase(j), act: referenciaAvance(j), est_rev: vacio(j, 'estadoRev') ? null : fecha(fechaDe(j, 'estadoRev')),
    deps: Array.isArray(j.deps) && j.deps.length ? JSON.stringify(j.deps.map((d: unknown) => (typeof d === 'string' ? d : JSON.stringify(d)))) : '',
    desde: fecha(fechaDe(j, 'faseDesde') ?? fechaDe(j, 'actualizada') ?? fechaDe(j, 'creada')), sin_sponsor: vacio(j, 'sponsor'), sin_bc: vacio(j, 'bc'),
    categoria: t('categoria').slice(0, 100), avance_reg: num(j, 'avance'),
    fin_real: fecha(fechaDe(j, 'finReal')), beneficio: num(j, 'beneficio'), area: t('area').slice(0, 400), cuenta_atraso: !hecho && estado !== 'Stand By' && enFases,
    moneda: monedaResumen(j), texto: [id, t('titulo'), t('lider'), t('sponsor'), t('proveedor'), t('desc')].join(' '),
  };
}

/* línea base para comparar valor ganado: solo cuenta completa (presupuesto, inicio y fin) */
function lineaBase(j: Obj): Pick<Resumen, 'base_pres' | 'base_ini' | 'base_fin'> {
  const b = j.base;
  if (!isObj(b) || !(num(b, 'pres') > 0) || (T(b, 'moneda') ?? monedaResumen(j)) !== monedaResumen(j) || vacio(b, 'inicio') || vacio(b, 'fin')) return { base_pres: 0, base_ini: null, base_fin: null };
  return { base_pres: num(b, 'pres'), base_ini: fecha(fechaDe(b, 'inicio')), base_fin: fecha(fechaDe(b, 'fin')) };
}

/* suma ponderada de la evaluación sin el factor del líder (depende de cuántos proyectos lleve ese día) ni el retorno (quien no ve montos no lo suma) */
function puntajeBase(j: Obj): number | null {
  const s = j.score;
  if (!isObj(s)) return null;
  const g = (k: string): number | null => { const t = T(s, k); return t === null || t === '' || isNaN(Number(t)) ? null : Number(t); };
  const valor = g('valor'), estr = g('estrategia'), esf = g('esfuerzo'), rie = g('riesgo');
  if (valor === null || estr === null || esf === null || rie === null) return null;
  return valor * 30 + estr * 25 + (6 - esf) * 15 + (6 - rie) * 5;
}

/** Calcula hasta `n` resúmenes pendientes dentro de la transacción en curso, en grupos. Devuelve cuántos calculó.
 *  `plazoMs` corta entre grupos: un guardado no paga el atraso que dejó una carga masiva (eso es de `npm run resumir`). */
export async function ponerAlDia(backend: Backend, n = 200, plazoMs = Infinity): Promise<number> {
  if (!backend.resumenPendiente) return 0;
  const uow = new UnitOfWork(backend, relojReal), ctx = new Ctx(uow, { email: null, service: true });
  const fases = JSON.stringify([await ctx.fases(false), await ctx.fases(true)]), hasta = Date.now() + plazoMs;
  let hechos = 0;
  while (hechos < n) {
    const pedir = Math.min(GRUPO, n - hechos), ids = await backend.resumenPendiente(pedir, fases);
    const cambios: Cambio[] = [];
    for (const id of ids) {
      let lista = 'APIH_Proyectos', r = await uow.row(lista, id);
      if (!r) { lista = 'APIH_Propuestas'; r = await uow.row(lista, id); }
      const j = r ? jd(r) : null;
      cambios.push({ t: 'resumen', id, r: j ? await resumenDe(ctx, lista, j, id) : null });
    }
    if (cambios.length) await backend.commit(cambios);
    hechos += ids.length;
    if (ids.length < pedir || Date.now() >= hasta) break;
  }
  return hechos;
}

const GRUPO = 20, PLAZO_AL_GUARDAR_MS = 300;
UnitOfWork.derivar = backend => ponerAlDia(backend, 200, PLAZO_AL_GUARDAR_MS);
