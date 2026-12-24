/* apih_importar_proyecto: «Completar con archivo» de un proyecto (formato apih-proyecto-archivo).
 * El servidor arma la vista previa y aplica con las mismas reglas de los formularios (guardarIniciativa,
 * guardarSubfase, guardarHito, guardarRiesgo). Con p_simular=true aplica dentro de la unidad de trabajo y
 * deshace todo: la vista previa es exactamente lo que pasaría al aplicar. La SPA solo muestra el resultado. */
import { T, deny, err, isArr, isObj, norm, type Obj } from '../lib/j.js';
import { add } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { bitacora } from '../domain/pipeline.js';
import { cmdEscritura, bool } from './tipos.js';
import { guardarIniciativa } from './iniciativa.js';
import { guardarHito, guardarSubfase } from './hitos.js';
import { guardarRiesgo } from './gestion.js';

const FICHA = ['titulo', 'desc', 'bc', 'sponsor', 'lider', 'negocio', 'categoria', 'resumen', 'logros', 'proximos', 'issue', 'riesgoTxt', 'avance', 'presupuesto', 'gastado', 'beneficio', 'inicioPlan', 'finPlan', 'finEst', 'rag', 'prioridad', 'moneda'];
const HITO = ['nombre', 'fase', 'resp', 'fecha', 'fechaReal', 'cat', 'desc', 'subfase', 'completado'];
const RIESGO = ['desc', 'cat', 'prob', 'imp', 'estado', 'dueno', 'fIdent', 'fRev', 'mit'];
const MAX_FILAS = 2000;

const sinPrefijo = (e: any): string => String(e?.detalle ?? e?.message ?? e).replace(/^APIH:\s*/, '');
const ver = (x: any): string => (x === '' || x == null ? '—' : String(x).slice(0, 70));
const vacio = (v: any) => v === undefined || v === null || v === '';
const igual = (a: any, b: any) => (vacio(a) && vacio(b)) || a === b || (typeof b === 'boolean' && !!a === b);
const sub = (o: Obj, ks: string[]): Obj => Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const difs = (antes: Obj, d: Obj): string[] => Object.keys(d).filter(k => !igual(antes[k], d[k])).map(k => `${k} ${ver(antes[k])} → ${ver(d[k])}`);

/** Acepta el texto del archivo (también envuelto en un bloque ```json) o el objeto ya leído */
function leerArchivo(a: any): Obj {
  if (isObj(a)) return a;
  if (typeof a !== 'string') err('falta el archivo');
  let t = (a as string).trim(); const m = /```(?:json)?\s*([\s\S]*?)```/.exec(t); if (m) t = m[1].trim();
  try { const o = JSON.parse(t); if (isObj(o)) return o; } catch { /* abajo */ }
  return err('el archivo no es un JSON válido');
}

export async function importarProyecto(ctx: Ctx, id: string, archivo: any, simular: boolean): Promise<Obj> {
  const ir = await ctx.puedeIni(id), i = jd(ir)!;
  if (await ctx.soloLectura()) deny('tu rol no permite editar este proyecto');
  const o = leerArchivo(archivo);
  if (T(o, 'formato') !== 'apih-proyecto-archivo') err('no es un archivo apih-proyecto-archivo');
  if (T(o, 'proyecto_id') !== id) err(`el archivo es de ${T(o, 'proyecto_id')}, no de ${id}`);
  const esProp = ir.lista === 'APIH_Propuestas', fs = await ctx.fases(esProp), hoy = await ctx.hoy();
  const omitidos: string[] = [], notas: string[] = [], pasos: { tx: string; cam: string[]; run: () => Promise<any> }[] = [];
  const nFilas = [o.hitos, o.riesgos, o.subfases].reduce((s, l) => s + (isArr(l) ? l.length : 0), 0);
  if (nFilas > MAX_FILAS) err(`el archivo supera ${MAX_FILAS} filas`);

  // 1) ficha y notas de fase: un solo guardado; si falla, se prueba campo por campo para omitir solo lo inválido
  const P = isObj(o.proyecto) ? o.proyecto : {}, dI: Obj = {};
  for (const k of Object.keys(P)) {
    if (!FICHA.includes(k)) { omitidos.push('Campo no editable por esta vía: ' + k); continue; }
    if (['presupuesto', 'gastado', 'beneficio', 'ahorroReal'].includes(k) && !(await ctx.veMontos())) { omitidos.push('Campo sin permiso de montos: ' + k); continue; }
    if (!igual(i[k], P[k])) dI[k === 'avance' ? 'avanceManual' : k] = P[k];
  }
  const ip = P.inicioPlan !== undefined ? P.inicioPlan : i.inicioPlan, fp = P.finPlan !== undefined ? P.finPlan : i.finPlan;
  const bloqueo = typeof ip === 'string' && typeof fp === 'string' && ip !== '' && fp !== '' && fp < ip ? 'finPlan es anterior a inicioPlan: no se aplica nada hasta corregir el archivo' : null;
  if (isObj(o.notas_de_fase)) {
    const fn: Obj = { ...(isObj(i.faseNota) ? i.faseNota : {}) }; let cam = false;
    for (const [fx, v] of Object.entries(o.notas_de_fase)) {
      if (!fs.includes(fx)) { omitidos.push(`Nota de fase: «${fx}» no es una fase de ${esProp ? 'propuesta' : 'proyecto'}`); continue; }
      if (typeof v !== 'string') { omitidos.push(`Nota de fase ${fx}: texto inválido`); continue; }
      if ((fn[fx] ?? '') === v.trim()) continue;
      if (v.trim()) fn[fx] = v.trim(); else delete fn[fx];
      cam = true; notas.push('Nota de fase ' + fx);
    }
    if (cam) dI.faseNota = fn;
  }
  const fichaTx = Object.keys(dI).filter(k => k !== 'faseNota').map(k => { const c = k === 'avanceManual' ? 'avance' : k; return `${c}: ${ver(i[c])} → ${ver(dI[k])}`; });
  if (Object.keys(dI).length) pasos.push({ tx: 'ficha', cam: [...fichaTx, ...notas], run: async () => {
    const m = ctx.uow.mark();
    try { await guardarIniciativa(ctx, id, null, dI); }
    catch {
      ctx.uow.rollback(m);
      const malos: string[] = [];
      for (const k of Object.keys(dI)) { const m1 = ctx.uow.mark(); try { await guardarIniciativa(ctx, id, null, { [k]: dI[k] }); } catch (e) { ctx.uow.rollback(m1); malos.push(`${k}: ${sinPrefijo(e)}`); } }
      if (malos.length === Object.keys(dI).length) throw new Error(malos.join(' | '));
      omitidos.push(...malos.map(x => 'Ficha ' + x));
    }
  } });

  // 2) subfases (antes que los hitos que las referencian)
  const subsDe = async (): Promise<Obj[]> => { const r = await ctx.ini(id); const j = jd(r) ?? {}; return isArr(j.subfases) ? j.subfases : []; };
  const subs0 = isArr(i.subfases) ? i.subfases : [];
  for (const x of isArr(o.subfases) ? o.subfases : []) {
    if (!isObj(x) || typeof x.nombre !== 'string') { omitidos.push('Subfase sin nombre válido'); continue; }
    const ex = subs0.find((s: Obj) => (x.id && s.id === x.id) || (s.fase === x.fase && norm(s.nombre) === norm(x.nombre)));
    const d = sub(x, ['nombre', 'fase', 'inicio', 'fin', 'resp', 'desc']);
    if (ex && ['nombre', 'fase', 'inicio', 'fin', 'resp', 'desc'].every(k => d[k] === undefined || igual(ex[k], d[k]))) continue;
    const tx = (ex ? `Subfase ${ex.nombre}: ` : 'Subfase NUEVA: ') + `${x.nombre} · ${x.fase ?? ''}`;
    pasos.push({ tx, cam: [tx], run: () => guardarSubfase(ctx, id, ex ? ex.id : null, ex ? { ...ex, ...d } : d) });
  }

  // 3) hitos
  const hitos0 = (await ctx.uow.rows('APIH_Hitos')).map(r => jd(r)).filter((h): h is Obj => !!h && T(h, 'ini') === id);
  const sfRef = async (ref: any, fase: string): Promise<string> => {
    if (vacio(ref)) return '';
    const L = await subsDe(), s = L.find(e => e.id === ref) ?? L.find(e => norm(e.nombre) === norm(String(ref)) && e.fase === fase) ?? L.find(e => norm(e.nombre) === norm(String(ref)));
    if (!s) throw new Error(`subfase «${ref}» no existe`);
    if (s.fase !== fase) throw new Error(`la subfase «${s.nombre}» es de ${s.fase} y el hito de ${fase}`);
    return s.id;
  };
  for (const h of isArr(o.hitos) ? o.hitos : []) {
    if (!isObj(h)) continue;
    const d = sub(h, HITO);
    if (h.id) {
      const x = hitos0.find(y => y.id === h.id);
      if (!x) { omitidos.push(`Hito ${h.id} no pertenece a este proyecto`); continue; }
      const c = difs(x, d); if (!c.length) continue;
      const tx = `Hito ${h.id}: ${c.join('; ')}`;
      pasos.push({ tx: 'hito ' + h.id, cam: [tx], run: async () => { if (d.subfase !== undefined) d.subfase = await sfRef(d.subfase, d.fase ?? x.fase); await guardarHito(ctx, h.id, d); } });
    } else {
      if (typeof h.nombre === 'string' && hitos0.some(y => norm(y.nombre) === norm(h.nombre))) { omitidos.push(`Hito nuevo «${h.nombre}» ya existe (se omite)`); continue; }
      const nw: Obj = { ini: id, fase: i.fase, resp: i.lider ?? '', completado: false, ...d };
      pasos.push({ tx: `hito nuevo «${ver(h.nombre)}»`, cam: [`Hito NUEVO: ${ver(h.nombre)} · ${nw.fase} · ${ver(h.fecha)}`], run: async () => { if (nw.subfase !== undefined) nw.subfase = await sfRef(nw.subfase, nw.fase); await guardarHito(ctx, null, nw); } });
    }
  }

  // 4) riesgos
  const riesgos0 = (await ctx.uow.rows('APIH_Riesgos')).map(r => jd(r)).filter((r): r is Obj => !!r && T(r, 'ini') === id);
  for (const q of isArr(o.riesgos) ? o.riesgos : []) {
    if (!isObj(q)) continue;
    const d = sub(q, RIESGO);
    if (q.id) {
      const x = riesgos0.find(y => y.id === q.id);
      if (!x) { omitidos.push(`Riesgo ${q.id} no pertenece a este proyecto`); continue; }
      const c = difs(x, d); if (!c.length) continue;
      const tx = `Riesgo ${q.id}: ${c.join('; ')}`;
      pasos.push({ tx: 'riesgo ' + q.id, cam: [tx], run: () => guardarRiesgo(ctx, q.id, d) });
    } else {
      const nw: Obj = { ini: id, dueno: i.lider ?? '', fIdent: hoy, fRev: add(hoy, 30), ...d };
      pasos.push({ tx: `riesgo nuevo «${ver(q.desc).slice(0, 30)}»`, cam: [`Riesgo NUEVO: ${ver(q.desc)} · ${ver(q.prob ?? 3)}×${ver(q.imp ?? 3)}`], run: () => guardarRiesgo(ctx, null, nw) });
    }
  }

  if (bloqueo) return { vistaPrevia: simular, bloqueo, cambios: pasos.flatMap(p => p.cam), omitidos, ok: 0, errores: [] };
  // 5) aplicar (o simular): cada paso con su punto de restauración, como apih_cargar_lote
  const inicio = ctx.uow.mark(), errores: string[] = [], cambios: string[] = []; let ok = 0;
  for (const p of pasos) {
    const m = ctx.uow.mark();
    try { await p.run(); ok++; cambios.push(...p.cam); } catch (e) { ctx.uow.rollback(m); errores.push(`${p.tx}: ${sinPrefijo(e)}`); }
  }
  if (simular) { ctx.uow.rollback(inicio); return { vistaPrevia: true, bloqueo: null, cambios, omitidos: [...omitidos, ...errores], ok, errores: [] }; }
  if (ok > 0) await bitacora(ctx, id, 'Cambio', `Completado con archivo: ${ok} cambio(s) aplicados${errores.length + omitidos.length ? `, ${errores.length + omitidos.length} omitidos` : ''}`);
  return { vistaPrevia: false, bloqueo: null, cambios, omitidos, ok, errores };
}

export const archivo = {
  apih_importar_proyecto: cmdEscritura(async (ctx, a) => importarProyecto(ctx, a.p_ini, a.p_archivo, bool(a.p_simular))),
};
