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
import { cierreAutomatico, guardarHito, guardarSubfase } from './hitos.js';
import { guardarRiesgo } from './gestion.js';
import { hitoRepetido, riesgoRepetido } from '../domain/identidad.js';
import { conflicto } from '../domain/concurrencia.js';
import { createHash } from 'node:crypto';

const FICHA = ['titulo', 'desc', 'bc', 'sponsor', 'lider', 'negocio', 'categoria', 'resumen', 'logros', 'proximos', 'issue', 'riesgoTxt', 'avance', 'presupuesto', 'gastado', 'beneficio', 'inicioPlan', 'finPlan', 'finEst', 'rag', 'prioridad', 'moneda'];
const HITO = ['nombre', 'fase', 'resp', 'fecha', 'cat', 'desc', 'subfase', 'completado'];
const RIESGO = ['desc', 'cat', 'prob', 'imp', 'estado', 'dueno', 'fIdent', 'fRev', 'mit'];
const MAX_FILAS = 2000;

const sinPrefijo = (e: any): string => String(e?.detalle ?? e?.message ?? e).replace(/^APIH:\s*/, '');
const ver = (x: any): string => (x === '' || x == null ? '—' : String(x).slice(0, 70));
const vacio = (v: any) => v === undefined || v === null || v === '';
const igual = (a: any, b: any) => (vacio(a) && vacio(b)) || a === b || (typeof b === 'boolean' && !!a === b);
const sub = (o: Obj, ks: string[]): Obj => Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const difs = (antes: Obj, d: Obj): string[] => Object.keys(d).filter(k => !igual(antes[k], d[k])).map(k => `${k} ${ver(antes[k])} → ${ver(d[k])}`);

/** Cambios efectivos: lo que quedó guardado, no lo que se pidió (incluye ajustes derivados) */
const efectivos = (antes: Obj, despues: Obj, ks: string[]): string[] => ks.filter(k => !igual(antes[k], despues[k]) && JSON.stringify(antes[k]) !== JSON.stringify(despues[k])).map(k => `${k}: ${ver(antes[k])} → ${ver(despues[k])}`);
type Paso = { tx: string; cam: string[]; run: () => Promise<{ cam?: string[]; om?: string[] } | void> };

/** Acepta el texto del archivo (también envuelto en un bloque ```json) o el objeto ya leído */
function leerArchivo(a: any): Obj {
  if (isObj(a)) return a;
  if (typeof a !== 'string') err('falta el archivo');
  let t = (a as string).trim(); const m = /```(?:json)?\s*([\s\S]*?)```/.exec(t); if (m) t = m[1].trim();
  try { const o = JSON.parse(t); if (isObj(o)) return o; } catch { /* abajo */ }
  return err('el archivo no es un JSON válido');
}

/** Versión de lo que la vista previa comparó: la ficha y sus hitos y riesgos tal como están guardados */
async function huella(ctx: Ctx, id: string): Promise<string> {
  const filas = [(await ctx.ini(id))?.datos ?? ''];
  for (const l of ['APIH_Hitos', 'APIH_Riesgos']) filas.push(...(await ctx.uow.rowsDe1(l, id)).map(r => r.datos).sort());
  return createHash('md5').update(filas.join('\n')).digest('hex');
}

export async function importarProyecto(ctx: Ctx, id: string, archivo: any, simular: boolean, version?: any): Promise<Obj> {
  const ir = await ctx.puedeIni(id), i = jd(ir)!;
  if (await ctx.soloLectura()) deny('tu rol no permite editar este proyecto');
  const o = leerArchivo(archivo);
  if (T(o, 'formato') !== 'apih-proyecto-archivo') err('no es un archivo apih-proyecto-archivo');
  if (T(o, 'proyecto_id') !== id) err(`el archivo es de ${T(o, 'proyecto_id')}, no de ${id}`);
  const actual = await huella(ctx, id);
  if (!simular && typeof version === 'string' && version !== actual) conflicto('el proyecto');   // cambió después de la vista previa: se revisa de nuevo
  const esProp = ir.lista === 'APIH_Propuestas', fs = await ctx.fases(esProp), hoy = await ctx.hoy();
  const omitidos: string[] = [], notas: string[] = [], pasos: Paso[] = [];
  let cerrar = false;
  const fila = async (lista: string, rid: string): Promise<Obj> => jd(await ctx.uow.row(lista, rid)) ?? {};
  const hito = async (hid: string | null, datos: Obj): Promise<string> => {
    const r = await guardarHito(ctx, hid, datos, true);
    if (r.cierrePendiente) cerrar = true;
    return r.id as string;
  };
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
    const m = ctx.uow.mark(), antes = await fila(ir.lista, id), rechazados: string[] = [], om: string[] = [];
    try { await guardarIniciativa(ctx, id, null, dI); }
    catch {
      ctx.uow.rollback(m);
      const malos: string[] = [];
      for (const k of Object.keys(dI)) { const m1 = ctx.uow.mark(); try { await guardarIniciativa(ctx, id, null, { [k]: dI[k] }); } catch (e) { ctx.uow.rollback(m1); malos.push(`${k}: ${sinPrefijo(e)}`); } }
      if (malos.length === Object.keys(dI).length) throw new Error(malos.join(' | '));
      om.push(...malos.map(x => 'Ficha ' + x));
      rechazados.push(...malos.map(x => x.slice(0, x.indexOf(':'))));
    }
    const despues = await fila(ir.lista, id), cam = efectivos(antes, despues, FICHA);
    const fa = isObj(antes.faseNota) ? antes.faseNota : {}, fd = isObj(despues.faseNota) ? despues.faseNota : {};
    cam.push(...fs.filter(f => (fa[f] ?? '') !== (fd[f] ?? '')).map(f => 'Nota de fase ' + f));
    for (const k of Object.keys(dI)) {
      if (k === 'faseNota' || rechazados.includes(k)) continue;
      const c = k === 'avanceManual' ? 'avance' : k;
      if (!cam.some(x => x.startsWith(c + ':'))) om.push(`Ficha ${c}: no produjo cambios`);
    }
    return { cam, om };
  } });

  // 2) subfases (antes que los hitos que las referencian)
  const subsDe = async (): Promise<Obj[]> => { const r = await ctx.ini(id); const j = jd(r) ?? {}; return isArr(j.subfases) ? j.subfases : []; };
  const subs0 = isArr(i.subfases) ? i.subfases : [];
  const vistos = new Map<string, Set<string>>(), subsVistas = new Set<string>();
  // una fila no puede pisar sin aviso un campo que ya trajo otra del mismo registro
  const repetida = (tipo: string, fila: Obj): boolean => {
    const k = `${tipo}:${fila.id}`, prev = vistos.get(k) ?? new Set<string>(), ks = Object.keys(fila).filter(x => x !== 'id');
    if (ks.some(x => prev.has(x))) { omitidos.push(`${tipo} ${fila.id}: fila repetida en el archivo (se omite)`); return true; }
    ks.forEach(x => prev.add(x)); vistos.set(k, prev); return false;
  };
  for (const x of isArr(o.subfases) ? o.subfases : []) {
    if (!isObj(x) || typeof x.nombre !== 'string') { omitidos.push('Subfase sin nombre válido'); continue; }
    if (x.id && repetida('Subfase', x)) continue;
    const firma = JSON.stringify([x.id ?? '', x.fase, norm(x.nombre), x.inicio ?? '', x.fin ?? '', x.resp ?? '', x.desc ?? '']);
    if (subsVistas.has(firma)) { omitidos.push(`Subfase «${x.nombre}»: fila repetida en el archivo (se omite)`); continue; }
    subsVistas.add(firma);
    const ex = subs0.find((s: Obj) => (x.id && s.id === x.id) || (s.fase === x.fase && norm(s.nombre) === norm(x.nombre)));
    const d = sub(x, ['nombre', 'fase', 'inicio', 'fin', 'resp', 'desc']);
    if (ex && ['nombre', 'fase', 'inicio', 'fin', 'resp', 'desc'].every(k => d[k] === undefined || igual(ex[k], d[k]))) continue;
    const tx = (ex ? `Subfase ${ex.nombre}: ` : 'Subfase NUEVA: ') + `${x.nombre} · ${x.fase ?? ''}`;
    pasos.push({ tx, cam: [tx], run: async () => { await guardarSubfase(ctx, id, ex ? ex.id : null, ex ? { ...ex, ...d } : d); } });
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
  for (const [n, h] of (isArr(o.hitos) ? o.hitos : []).entries()) {
    if (!isObj(h)) { omitidos.push(`Fila ${n + 1} de hitos: no es un registro (se omite)`); continue; }
    if (h.id && repetida('Hito', h)) continue;
    const d = sub(h, HITO);
    const x = h.id ? hitos0.find(y => y.id === h.id) : undefined;
    if (h.id && !x) { omitidos.push(`Hito ${h.id} no pertenece a este proyecto`); continue; }
    if (h.fechaReal !== undefined && !igual(x?.fechaReal, h.fechaReal)) omitidos.push(`Hito ${h.id ?? '«' + ver(h.nombre) + '»'}: fechaReal ${ver(h.fechaReal)} no se importa (la registra el sistema al completar el hito)`);
    if (x) {
      const c = difs(x, d); if (!c.length) continue;
      pasos.push({ tx: 'hito ' + h.id, cam: [`Hito ${h.id}: ${c.join('; ')}`], run: async () => {
        const antes = await fila('APIH_Hitos', x.id);
        if (d.subfase !== undefined) d.subfase = await sfRef(d.subfase, d.fase ?? x.fase);
        await hito(x.id, d);
        const cam = efectivos(antes, await fila('APIH_Hitos', x.id), [...HITO, 'fechaReal']);
        return cam.length ? { cam: [`Hito ${x.id}: ${cam.join('; ')}`] } : { cam: [], om: [`Hito ${x.id}: no produjo cambios`] };
      } });
    } else {
      const nw: Obj = { ini: id, fase: i.fase, resp: i.lider ?? '', completado: false, ...d };
      pasos.push({ tx: `hito nuevo «${ver(h.nombre)}»`, cam: [`Hito NUEVO: ${ver(h.nombre)} · ${nw.fase} · ${ver(h.fecha)}`], run: async () => {
        // contra lo guardado y lo ya aplicado de este archivo
        if (await hitoRepetido(ctx, id, h.nombre, h.fase)) return { cam: [], om: [`Fila ${n + 1} de hitos: «${ver(h.nombre)}» ya existe (se omite)`] };
        if (nw.subfase !== undefined) nw.subfase = await sfRef(nw.subfase, nw.fase);
        const g = await fila('APIH_Hitos', await hito(null, nw));
        return { cam: [`Hito NUEVO: ${ver(g.nombre)} · ${g.fase} · ${ver(g.fecha)}`] };
      } });
    }
  }

  // 4) riesgos
  const riesgos0 = (await ctx.uow.rows('APIH_Riesgos')).map(r => jd(r)).filter((r): r is Obj => !!r && T(r, 'ini') === id);
  for (const [n, q] of (isArr(o.riesgos) ? o.riesgos : []).entries()) {
    if (!isObj(q)) { omitidos.push(`Fila ${n + 1} de riesgos: no es un registro (se omite)`); continue; }
    if (q.id && repetida('Riesgo', q)) continue;
    const d = sub(q, RIESGO);
    if (q.id) {
      const x = riesgos0.find(y => y.id === q.id);
      if (!x) { omitidos.push(`Riesgo ${q.id} no pertenece a este proyecto`); continue; }
      const c = difs(x, d); if (!c.length) continue;
      pasos.push({ tx: 'riesgo ' + q.id, cam: [`Riesgo ${q.id}: ${c.join('; ')}`], run: async () => {
        const antes = await fila('APIH_Riesgos', x.id);
        await guardarRiesgo(ctx, x.id, d);
        const cam = efectivos(antes, await fila('APIH_Riesgos', x.id), RIESGO);
        return cam.length ? { cam: [`Riesgo ${x.id}: ${cam.join('; ')}`] } : { cam: [], om: [`Riesgo ${x.id}: no produjo cambios`] };
      } });
    } else {
      const nw: Obj = { ini: id, dueno: i.lider ?? '', fIdent: hoy, fRev: add(hoy, 30), ...d };
      pasos.push({ tx: `riesgo nuevo «${ver(q.desc).slice(0, 30)}»`, cam: [`Riesgo NUEVO: ${ver(q.desc)} · ${ver(q.prob ?? 3)}×${ver(q.imp ?? 3)}`], run: async () => {
        if (await riesgoRepetido(ctx, id, q.desc)) return { cam: [], om: [`Riesgo «${ver(q.desc).slice(0, 60)}» ya existe (se omite)`] };
        await guardarRiesgo(ctx, null, nw);
      } });
    }
  }

  if (bloqueo) return { vistaPrevia: simular, bloqueo, cambios: pasos.flatMap(p => p.cam), omitidos, ok: 0, errores: [] };
  // 5) aplicar (o simular): cada paso con su punto de restauración, como apih_cargar_lote
  const inicio = ctx.uow.mark(), errores: string[] = [], cambios: string[] = []; let ok = 0;
  for (const p of pasos) {
    const m = ctx.uow.mark();
    try {
      const r = await p.run(), cam = r?.cam ?? p.cam;
      if (cam.length) { ok++; cambios.push(...cam); } else ctx.uow.rollback(m);
      omitidos.push(...(r?.om ?? []));
    } catch (e) { ctx.uow.rollback(m); errores.push(`${p.tx}: ${sinPrefijo(e)}`); }
  }
  // con todas las filas aplicadas (hitos y riesgos), la misma regla de cierre del formulario
  if (cerrar && (await cierreAutomatico(ctx, id))) cambios.push('Estado: En curso → Finalizado (cierre automático)');
  if (simular) { ctx.uow.rollback(inicio); return { vistaPrevia: true, bloqueo: null, cambios, omitidos: [...omitidos, ...errores], ok, errores: [], version: actual }; }
  if (ok > 0) await bitacora(ctx, id, 'Cambio', `Completado con archivo: ${ok} cambio(s) aplicados${errores.length + omitidos.length ? `, ${errores.length + omitidos.length} omitidos` : ''}`);
  return { vistaPrevia: false, bloqueo: null, cambios, omitidos, ok, errores };
}

export const archivo = {
  apih_importar_proyecto: cmdEscritura(async (ctx, a) => importarProyecto(ctx, a.p_ini, a.p_archivo, bool(a.p_simular), a.p_version)),
};
