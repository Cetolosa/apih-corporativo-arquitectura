/* Metodología (fases): cuando Administra renombra, elimina o restablece una fase, el servidor mueve las iniciativas, subfases, notas y hitos que la usan.
   El orden y los nombres de las fases viven en la configuración (cfg.metodo); aquí solo se arrastran los registros. apih_fase_cascada. */
import { T, arr, deny, err, isObj, merge, type Obj } from '../lib/j.js';
import { Ctx, jd } from '../domain/ctx.js';
import { bitacora, escribirPlano, conInterno } from '../domain/pipeline.js';
import { cmdEscritura } from './tipos.js';

const INI = ['APIH_Proyectos', 'APIH_Propuestas'];
const BASE_PROP = ['Recepción', 'Evaluación', 'Caso de Negocio', 'Aprobación'], BASE_PRJ = ['Planificación', 'Ejecución', 'Transición', 'Cierre'];
const claveFase = (o: Obj | null | undefined, de: string, a: string): Obj | undefined => {
  if (!isObj(o) || !(de in o)) return undefined;
  const { [de]: v, ...resto } = o; return { ...resto, [a]: v };
};

export async function faseCascada(ctx: Ctx, accion: string, de: string, a: string | null): Promise<Obj> {
  if ((await ctx.rol()) !== 'admin') deny('solo Administra cambia la metodología');
  if (!['renombrar', 'eliminar', 'restablecer'].includes(accion)) err('acción inválida', 'accion');
  if (accion !== 'restablecer' && (de === '' || a === null || a === '')) err('indica la fase actual y la nueva', 'fase');
  let ini = 0, hit = 0;
  await conInterno(ctx, async () => {
    for (const lista of INI) for (const r of await ctx.uow.rows(lista)) {
      let j = jd(r); if (!j) continue;
      const prop = lista === 'APIH_Propuestas' || T(j, 'tipo') === 'Propuesta';
      let cambio = false;
      if (accion === 'renombrar') {
        if (T(j, 'fase') === de) { j = merge(j, { fase: a! }); cambio = true; }
        if (arr(j.subfases).some(s => isObj(s) && T(s, 'fase') === de)) { j = merge(j, { subfases: arr(j.subfases).map(s => (isObj(s) && T(s, 'fase') === de ? merge(s, { fase: a! }) : s)) }); cambio = true; }
        const fn = claveFase(j.faseNota, de, a!); if (fn) { j = merge(j, { faseNota: fn }); cambio = true; }
        const ff = claveFase(j.fasesFechas, de, a!); if (ff) { j = merge(j, { fasesFechas: ff }); cambio = true; }
      } else if (accion === 'eliminar') {
        if (T(j, 'fase') === de) err(`hay iniciativas en «${de}»: muévelas de fase antes de eliminarla`, 'fase');
      } else {
        const keep = prop ? BASE_PROP : BASE_PRJ, f = T(j, 'fase');
        if (f !== null && !keep.includes(f)) { j = merge(j, { fase: prop ? 'Evaluación' : 'Ejecución' }); cambio = true; }
      }
      if (cambio) { await escribirPlano(ctx, lista, r.id, j); ini++; }
    }
    for (const r of await ctx.uow.rows('APIH_Hitos')) {
      const j = jd(r); if (!j) continue; const f = T(j, 'fase');
      if (accion === 'restablecer' ? f !== null && f !== '' && ![...BASE_PROP, ...BASE_PRJ].includes(f) : f === de) {
        await escribirPlano(ctx, 'APIH_Hitos', r.id, accion === 'restablecer' ? merge(j, { fase: '' }) : merge(j, { fase: a! })); hit++;
      }
    }
    if (ini + hit > 0) await bitacora(ctx, null, 'Cambio', `Metodología: ${accion}${de ? ' «' + de + '»' : ''}${a ? ' → «' + a + '»' : ''} (${ini} iniciativas, ${hit} hitos)`);
  });
  return { iniciativas: ini, hitos: hit };
}
export const metodologia = { apih_fase_cascada: cmdEscritura(async (ctx, a) => faseCascada(ctx, String(a.p_accion ?? ''), String(a.p_de ?? ''), a.p_a == null ? null : String(a.p_a))) };
