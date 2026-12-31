/* Presentaciones: qué elementos entran en el material del comité. Las reglas de inclusión y las marcas viven aquí; la SPA solo muestra el resultado.
   apih_pres_evaluar (lectura), apih_pres_marcar y apih_pres_aplicar_reglas (escritura). */
import { T, isArr, isObj, merge, omit, num, err, deny, ApihError, type Obj } from '../lib/j.js';
import { dia } from '../lib/fecha.js';
import { Ctx } from '../domain/ctx.js';
import { vis } from '../domain/lectura.js';
import { bitacora, escribirPlano } from '../domain/pipeline.js';
import { calculosBase } from './calculos.js';
import { cmdEscritura, cmdLectura } from './tipos.js';

type Clase = 'prj' | 'prop' | 'hito' | 'rsk' | 'dec' | 'bit';
const LISTAS: Record<Clase, string[]> = { prj: ['APIH_Proyectos'], prop: ['APIH_Propuestas', 'APIH_Proyectos'], hito: ['APIH_Hitos'], rsk: ['APIH_Riesgos'], dec: ['APIH_Decisiones'], bit: ['APIH_Bitacora'] };
const CAMPOS_TEXTO = ['resumen', 'logros', 'proximos', 'issue'];
export interface Reglas { hitosDias: number; riesgoMin: number; soloEnCurso: boolean; soloAtencion: boolean; propAprob: boolean; decPend: boolean }
/** Reglas efectivas: lo que la persona dejó explícito, y para lo demás el valor por defecto del servidor (el umbral de riesgo sale del umbral crítico de la organización). */
async function reglasDe(ctx: Ctx, r: any): Promise<Reglas> {
  const o = isObj(r) ? r : {}, cfg = await ctx.cfg();
  const n = (v: any, d: number) => Math.max(1, Number(v) || d), b = (v: any, d: boolean) => (typeof v === 'boolean' ? v : d);
  return { hitosDias: n(o.hitosDias, 30), riesgoMin: n(o.riesgoMin, num(cfg, 'umbralCritico') || 15), soloEnCurso: b(o.soloEnCurso, true), soloAtencion: b(o.soloAtencion, false), propAprob: b(o.propAprob, true), decPend: b(o.decPend, true) };
}
const clase = (v: any): Clase => (v === 'prj' || v === 'prop' || v === 'hito' || v === 'rsk' || v === 'dec' || v === 'bit' ? v : err('clase de elemento inválida', 'k'));

interface Item { k: Clase; id: string }
const itemsDe = (v: any): Item[] => (isArr(v) ? v : []).filter(isObj).map(x => ({ k: clase(x.k), id: String(x.id ?? '') })).filter(x => x.id !== '');

async function buscar(ctx: Ctx, it: Item): Promise<{ lista: string; id: string; j: Obj } | null> {
  const todos = await vis(ctx, ...LISTAS[it.k]);
  const r = todos.find(x => x.id === it.id);
  if (!r) return null;
  if (it.k === 'prj' && T(r.j, 'tipo') === 'Propuesta') return null;
  if (it.k === 'prop' && T(r.j, 'tipo') !== 'Propuesta' && r.lista !== 'APIH_Propuestas') return null;
  return r;
}

/** Evalúa una regla de inclusión: la única definición. */
function evaluar(k: Clase, j: Obj, R: Reglas, hoy: string, calc: Obj, id: string): { ok: boolean; why: string } {
  if (k === 'prj') {
    const estado = T(j, 'estado') ?? '', atras = !!calc.ini?.[id]?.atrasado, rag = T(j, 'rag') ?? '';
    if (R.soloEnCurso && estado !== 'En curso') return { ok: false, why: 'Estado ' + estado };
    if (R.soloAtencion && !(rag !== 'Verde' || atras)) return { ok: false, why: 'Verde y sin atraso' };
    return { ok: true, why: estado + ' · ' + rag + (atras ? ' · atrasado' : '') };
  }
  if (k === 'prop') {
    const fase = T(j, 'fase') ?? '', estado = T(j, 'estado') ?? '';
    if (R.propAprob && !(fase === 'Aprobación' && estado === 'Vigente')) return { ok: false, why: 'Fase ' + fase + (estado !== 'Vigente' ? ' · ' + estado : '') };
    return { ok: true, why: fase + ' · ' + estado };
  }
  if (k === 'hito') {
    if (j.completado === true) return { ok: false, why: 'Ya completado' };
    const f = T(j, 'fecha'); if (!f) return { ok: false, why: 'Sin fecha' };
    const d = dia(f) - dia(hoy);
    return d <= R.hitosDias ? { ok: true, why: d < 0 ? 'Vencido hace ' + -d + ' d' : 'En ' + d + ' d' } : { ok: false, why: 'A ' + d + ' d (> ' + R.hitosDias + ')' };
  }
  if (k === 'rsk') {
    if (T(j, 'estado') === 'Cerrado') return { ok: false, why: 'Cerrado' };
    const e = Number(calc.riesgos?.[id]?.expo ?? num(j, 'prob') * num(j, 'imp'));
    return e >= R.riesgoMin ? { ok: true, why: 'Exposición ' + e } : { ok: false, why: 'Exposición ' + e + ' (< ' + R.riesgoMin + ')' };
  }
  if (k === 'dec') {
    const estado = T(j, 'estado') ?? '';
    if (R.decPend && estado !== 'Pendiente') return { ok: false, why: estado };
    return { ok: true, why: estado };
  }
  return { ok: true, why: '' };
}

/** Marca o desmarca un elemento (o un texto de la ficha). Devuelve false si la persona no puede modificar ese registro. */
async function marcar(ctx: Ctx, r: { lista: string; id: string; j: Obj }, incluir: boolean, campo?: string | null): Promise<boolean> {
  const ini = r.lista === 'APIH_Proyectos' || r.lista === 'APIH_Propuestas' ? r.id : T(r.j, 'ini');
  try {
    if (ini) await ctx.puedeIni(ini);
    else if (!(await ctx.escribe(r.lista, r.id, null))) return false;
  } catch (e) { if (e instanceof ApihError && e.code === '42501') return false; throw e; }
  let j = r.j;
  if (campo) {
    if (!CAMPOS_TEXTO.includes(campo)) err('texto no marcable', 'campo');
    const inc = { ...(isObj(j.incTxt) ? j.incTxt : {}) }; if (incluir) delete inc[campo]; else inc[campo] = false;
    j = Object.keys(inc).length ? merge(j, { incTxt: inc }) : omit(j, 'incTxt');
  } else j = incluir ? omit(j, 'inPres') : merge(j, { inPres: false });
  if (JSON.stringify(j) !== JSON.stringify(r.j)) await escribirPlano(ctx, r.lista, r.id, j);
  return true;
}

export const presentaciones = {
  /** → { reglas: efectivas, items: { 'prj:PRJ-001': { ok, why }, … } } */
  apih_pres_evaluar: cmdLectura(async (ctx, a) => {
    const R = await reglasDe(ctx, a.p_reglas), calc = await calculosBase(ctx), items: Obj = {};
    for (const it of itemsDe(a.p_items)) { const r = await buscar(ctx, it); if (r) items[it.k + ':' + it.id] = evaluar(it.k, r.j, R, calc.hoy, calc, it.id); }
    return { reglas: R, items };
  }),
  /** p_items: [{k, id, incluir, campo?}] */
  apih_pres_marcar: cmdEscritura(async (ctx, a) => {
    let n = 0, omitidos = 0;
    for (const x of isArr(a.p_items) ? a.p_items : []) {
      if (!isObj(x)) continue;
      const it = { k: clase(x.k), id: String(x.id ?? '') }, r = await buscar(ctx, it);
      if (!r) { omitidos++; continue; }
      if (await marcar(ctx, r, x.incluir !== false, x.campo ?? null)) n++; else omitidos++;
    }
    return { n, omitidos };
  }),
  /** Aplica las reglas a los elementos indicados: lo que no cumple queda fuera. → { fuera, dentro } */
  apih_pres_aplicar_reglas: cmdEscritura(async (ctx, a) => {
    if (await ctx.soloLectura()) deny('tu rol o el modo solo lectura no permiten aplicar las reglas');
    const R = await reglasDe(ctx, a.p_reglas), calc = await calculosBase(ctx); let fuera = 0, dentro = 0;
    for (const it of itemsDe(a.p_items).filter(x => x.k !== 'bit')) {
      const r = await buscar(ctx, it); if (!r) continue;
      const ok = evaluar(it.k, r.j, R, calc.hoy, calc, it.id).ok;
      if (await marcar(ctx, r, ok)) { if (ok) dentro++; else fuera++; }
    }
    // sin ningún elemento que la persona pueda modificar no queda rastro
    if (dentro + fuera > 0) await bitacora(ctx, null, 'Cambio', 'Presentación: reglas aplicadas (' + fuera + ' elementos fuera)');
    return { fuera, dentro };
  }),
};
