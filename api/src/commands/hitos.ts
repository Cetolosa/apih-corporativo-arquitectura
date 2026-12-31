/* Hitos y subfases: apih_guardar_hito, apih_hito_estado, apih_plantilla_hitos, apih_guardar_subfase, apih_eliminar_subfase. */
import { claveHito } from '../domain/identidad.js';
import { T, arr, deny, err, isArr, isObj, jeq, merge, noExiste, norm, num, omit, txt, limpiar, type Obj } from '../lib/j.js';
import { compararConAntes, sinCambiosAjenos } from '../domain/concurrencia.js';
import { ISO, fechaValida, fmtFecha, add } from '../lib/fecha.js';
import { Ctx, jd } from '../domain/ctx.js';
import { avanceFila, hitosDe, ventanas } from '../domain/plan.js';
import { bitacora, conInterno, escribirCmd, escribirFila, escribirPlano, exigirCampos, nuevoId } from '../domain/pipeline.js';
import { cmdEscritura, bool } from './tipos.js';
import { faltanTransicion } from './ciclo.js';

/** Categorías de hito: las de la configuración o, si no hay, las de fábrica (una sola definición para formularios e importaciones) */
export const CATS_HITO = ['Entregable', 'Gobierno', 'Técnico', 'Proveedor', 'Pago', 'Comunicación', 'Otro'];
export async function catsHito(ctx: Ctx): Promise<string[]> { const c = (await ctx.cfg()).hitoCats; return isArr(c) && c.length > 0 ? c.map(String) : CATS_HITO; }

const hecho = (h: Obj): boolean => h.completado === true || T(h, 'completado') === 'true';

/** Única regla de cierre automático: proyecto En curso, en la última fase y sin nada pendiente para Cierre → Finalizado.
 *  Se evalúa al completar un hito, al crearlo ya completado y al terminar una importación. */
export async function cierreAutomatico(ctx: Ctx, ini: string): Promise<boolean> {
  const ir = await ctx.ini(ini);
  if (!ir || ir.lista !== 'APIH_Proyectos') return false;
  const i = jd(ir)!, fs = await ctx.fases(false), fase = T(i, 'fase'), hoy = ctx.hoyReal;
  if (T(i, 'estado') !== 'En curso' || fase !== fs[fs.length - 1]) return false;
  return conInterno(ctx, async () => {
    if ((await faltanTransicion(ctx, ir.id, 'Cierre')).length > 0) return false;
    const f = await avanceFila(ctx, merge(i, { estado: 'Finalizado', finReal: hoy, estadoMotivo: '', estadoRev: null, actualizada: hoy }), ir.id, hoy);
    await escribirFila(ctx, ir.lista, ir.id, 'p1.' + JSON.stringify(f));
    await bitacora(ctx, ini, 'Cambio', 'Estado: En curso → Finalizado — cierre automático: se completó lo último de la fase ' + fase);
    return true;
  });
}

/** `diferirCierre`: quien aplica varias filas (importaciones) evalúa el cierre una sola vez, al final */
export async function hitoEstado(ctx: Ctx, id: string, completado: boolean, diferirCierre = false): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  const hoy = ctx.hoyReal;
  const r = await ctx.uow.row('APIH_Hitos', id);
  if (!r) noExiste(`el hito ${id} no existe`);
  if (!(await ctx.editaArea(r!.area))) deny('sin permiso para editar hitos de esta área');
  const h0 = jd(r)!;
  // repetir el estado vigente no es una transición: conserva la fecha real y no anota nada
  if (hecho(h0) === completado) return { completado, fechaReal: h0.fechaReal ?? null, autoCompletado: false };
  const h = merge(h0, { completado, fechaReal: completado ? hoy : null });
  return conInterno(ctx, async () => {
    await escribirFila(ctx, 'APIH_Hitos', id, 'p1.' + JSON.stringify(h));
    const ir = await ctx.ini(T(h, 'ini') ?? '');
    if (ir) {
      let i = merge(jd(ir)!, { actualizada: hoy });
      if (ir.lista === 'APIH_Proyectos') i = await avanceFila(ctx, i, ir.id, hoy);
      await escribirFila(ctx, ir.lista, ir.id, 'p1.' + JSON.stringify(i));
    }
    await bitacora(ctx, T(h, 'ini'), 'Actualización', (completado ? 'Hito completado: ' : 'Hito reabierto: ') + (T(h, 'nombre') ?? ''));
    const auto = completado && !diferirCierre && (await cierreAutomatico(ctx, T(h, 'ini') ?? ''));
    return { completado, fechaReal: h.fechaReal ?? null, autoCompletado: auto };
  });
}

export async function guardarHito(ctx: Ctx, pId: string | null, pDatos: Obj, diferirCierre = false): Promise<Obj> {
  await exigirCampos(ctx, 'APIH_Hitos', pDatos);
  const hoy = await ctx.hoy(), nw = pId == null || pId.trim() === '';
  const d = limpiar(pDatos, ['id', 'fechaReal']);
  let h0: Obj = {}, comp0 = false;
  if (!nw) {
    const r = await ctx.uow.row('APIH_Hitos', pId!);
    if (!r) noExiste(`el hito ${pId} no existe`);
    h0 = jd(r) ?? {}; comp0 = h0.completado === true || T(h0, 'completado') === 'true';
    await ctx.puedeIni(T(h0, 'ini'));
  }
  let h = merge(h0, d);
  const ir = await ctx.puedeIni(T(h, 'ini')), i = jd(ir)!;
  if (txt(h, 'nombre') === null) err('el hito necesita nombre', 'nombre');
  if (txt(h, 'fecha') === null) err('indica la fecha del hito', 'fecha');
  const avisos: string[] = [];
  const dmax = Math.trunc(await ctx.cfgNum('descMax'));
  if ((T(h, 'peso') ?? '') === '') h = omit(h, 'peso');
  else if (typeof h.peso !== 'number' && !/^\d+(\.\d+)?$/.test(T(h, 'peso')!)) err('el peso debe ser un número', 'peso');
  else { const pw = Number(T(h, 'peso')); h = merge(h, { peso: pw }); if (pw < 0 || pw > 100) err('el peso va de 0 a 100', 'peso'); }
  if (txt(h, 'subfase') === null) h = omit(h, 'subfase');
  else {
    const sx = arr(i.subfases).find(x => T(x, 'id') === T(h, 'subfase'));
    if (!sx) err('la subfase elegida no es de esta iniciativa', 'subfase');
    if (txt(h, 'fase') === null) h = merge(h, { fase: T(sx, 'fase') });
    if (T(h, 'fase') !== T(sx, 'fase')) err(`la subfase «${T(sx, 'nombre')}» es de ${T(sx, 'fase')}: el hito debe estar en esa fase`, 'fase');
    if (txt(h, 'fecha') !== null && txt(sx, 'inicio') !== null && txt(sx, 'fin') !== null) {
      if (!fechaValida(T(h, 'fecha')!)) err('fecha inválida', 'fecha');
      if (T(h, 'fecha')! < T(sx, 'inicio')! || T(h, 'fecha')! > T(sx, 'fin')!)
        avisos.push(`la fecha del hito queda fuera de la subfase «${T(sx, 'nombre')}» (${fmtFecha(T(sx, 'inicio'))} a ${fmtFecha(T(sx, 'fin'))})`);
    }
  }
  if (txt(d, 'cat') !== null && T(d, 'cat') !== T(h0, 'cat') && !(await catsHito(ctx)).includes(T(d, 'cat')!)) err(`categoría de hito inválida (${T(d, 'cat')})`, 'cat');
  if (txt(h, 'desc') === null) h = omit(h, 'desc');
  else if ([...T(h, 'desc')!.trim()].length > dmax) err(`la descripción no puede superar ${dmax} caracteres`, 'desc');
  else h = merge(h, { desc: T(h, 'desc')!.trim() });
  const comp1 = h.completado === true || T(h, 'completado') === 'true';
  let id_: string;
  if (nw) { h = merge(h, { completado: comp1, fechaReal: comp1 ? hoy : null }); id_ = await nuevoId(ctx, 'APIH_Hitos', 'HIT'); }
  else { id_ = pId!; h = merge(h, { completado: comp0, fechaReal: h0.fechaReal === undefined ? null : h0.fechaReal }); }
  await escribirPlano(ctx, 'APIH_Hitos', id_, h);
  await conInterno(ctx, async () => {
    const cur = jd(await ctx.uow.row(ir.lista, ir.id))!;
    await escribirFila(ctx, ir.lista, ir.id, 'p1.' + JSON.stringify(merge(cur, { actualizada: hoy })));
  });
  await bitacora(ctx, T(h, 'ini'), 'Cambio', nw ? `Hito creado: ${T(h, 'nombre')} (${fmtFecha(T(h, 'fecha'))})` : `Hito actualizado: ${T(h, 'nombre')}`);
  if (!nw && comp1 !== comp0) await hitoEstado(ctx, id_, comp1, diferirCierre);
  const completa = comp1 && (nw || !comp0);
  if (nw && completa && !diferirCierre) await cierreAutomatico(ctx, T(h, 'ini') ?? '');
  return { id: id_, avisos, ...(diferirCierre && completa ? { cierrePendiente: T(h, 'ini') } : {}) };
}

/** apih_plantilla_hitos: crea los hitos de la plantilla de un tipo de iniciativa */
export async function plantillaHitos(ctx: Ctx, ini: string, tipo: string, fases: string[], base: string, resp: string): Promise<number> {
  const m = (await ctx.cfg()).metodo, t = arr(isObj(m) ? m.tipos : null).find(x => T(x, 'nombre') === tipo);
  if (!t) return 0;
  let n = 0;
  for (const h of arr(t.hitos)) {
    if (!fases.includes(T(h, 'fase') ?? '')) continue;
    if ((await hitosDe(ctx, ini)).some(x => claveHito(x.nombre, x.fase) === claveHito(h.n, h.fase))) continue;
    const hid = await nuevoId(ctx, 'APIH_Hitos', 'HIT');
    await escribirPlano(ctx, 'APIH_Hitos', hid, { ini, nombre: T(h, 'n'), fase: T(h, 'fase'), fecha: add(base, Math.trunc(num(h, 'dias'))), completado: false, fechaReal: null, resp: resp ?? '' });
    n++;
  }
  return n;
}

export async function guardarSubfase(ctx: Ctx, pIni: string, pId: string | null, d: Obj, antes?: Obj): Promise<Obj> {
  const ir = await ctx.puedeIni(pIni), i = jd(ir)!, esProp = ir.lista === 'APIH_Propuestas', fs = await ctx.fases(esProp);
  let subs = arr(i.subfases);
  const nw = pId == null || pId.trim() === '';
  const tt = (k: string) => (T(d, k) ?? '').trim();
  const nom = tt('nombre'), fase = tt('fase'), resp = tt('resp'), de = tt('desc');
  if (nom === '') err('escribe el nombre de la subfase', 'nombre');
  if ([...nom].length > 120 || [...resp].length > 120) err('nombre y responsable: hasta 120 caracteres', 'nombre');
  if ([...de].length > 500) err('la descripción no puede superar 500 caracteres', 'desc');
  if (!fs.includes(fase)) err('elige la fase de la subfase', 'fase');
  let ex: Obj | undefined;
  if (!nw) { ex = subs.find(e => T(e, 'id') === pId); if (!ex) err(`la subfase ${pId} no existe`, 'nombre'); }
  if (ex && antes) compararConAntes(ex, antes, d);
  const w = (await ventanas(ctx, i, pIni, esProp)).find(e => e.fase === fase);
  if (!w || w.ini == null || w.fin == null) err(`la fase ${fase} no tiene inicio y fin: define las fechas plan del proyecto`, 'fase');
  let ini_: string | null = tt('inicio') || null, fin_: string | null = tt('fin') || null;
  if (ex && T(ex, 'fase') !== fase && ini_ === (T(ex, 'inicio') ?? null) && fin_ === (T(ex, 'fin') ?? null)) { ini_ = null; fin_ = null; }
  if (ini_ !== null && !ISO.test(ini_)) err('fecha de inicio inválida', 'inicio');
  if (fin_ !== null && !ISO.test(fin_)) err('fecha de fin inválida', 'fin');
  ini_ = ini_ ?? w!.ini; fin_ = fin_ ?? w!.fin;
  if (fin_! < ini_!) err('el fin de la subfase no puede ser anterior a su inicio', 'fin');
  if (ini_! < w!.ini || fin_! > w!.fin) err(`la subfase debe quedar dentro de ${fase} (${fmtFecha(w!.ini)} → ${fmtFecha(w!.fin)})`, 'inicio');
  const cambiaIdentidad = !ex || T(ex, 'fase') !== fase || norm(T(ex, 'nombre')) !== norm(nom);   // datos ya repetidos siguen siendo editables
  if (cambiaIdentidad && subs.some(e => T(e, 'id') !== pId && T(e, 'fase') === fase && norm(T(e, 'nombre')) === norm(nom))) err(`ya existe una subfase «${nom}» en ${fase}`, 'nombre');
  const sf: Obj = { nombre: nom, fase, inicio: ini_, fin: fin_, resp };
  if (de !== '') sf.desc = de;
  let sid: string;
  if (nw) {
    let n = 0;
    for (const e of subs) { const mm = /SF(\d+)$/.exec(T(e, 'id') ?? ''); if (mm) n = Math.max(n, Number(mm[1])); }
    sid = `${pIni}-SF${n + 1}`;
    subs = [...subs, merge(sf, { id: sid })];
  } else {
    sid = pId!;
    subs = subs.map(e => (T(e, 'id') === pId ? merge(omit(e, 'desc'), sf, { id: pId }) : e));
    if (T(ex!, 'fase') !== fase) {
      await conInterno(ctx, async () => {
        for (const r of await ctx.uow.rows('APIH_Hitos')) { const x = jd(r); if (x && T(x, 'ini') === pIni && T(x, 'subfase') === pId) await escribirFila(ctx, 'APIH_Hitos', r.id, 'p1.' + JSON.stringify(merge(x, { fase }))); }
      });
    }
  }
  await escribirCmd(ctx, ir.lista, pIni, merge(i, { subfases: subs, actualizada: await ctx.hoy() }));
  await bitacora(ctx, pIni, 'Cambio', `${nw ? 'Subfase creada: ' : 'Subfase actualizada: '}${nom} · ${fase} · ${fmtFecha(ini_!)} → ${fmtFecha(fin_!)}`);
  return { id: sid };
}

export async function eliminarSubfase(ctx: Ctx, pIni: string, pId: string): Promise<Obj> {
  const ir = await ctx.puedeIni(pIni), i = jd(ir)!, subs = arr(i.subfases);
  const ex = subs.find(e => T(e, 'id') === pId);
  if (!ex) noExiste(`la subfase ${pId} no existe`);
  let nh = 0;
  await conInterno(ctx, async () => {
    for (const r of await ctx.uow.rows('APIH_Hitos')) { const x = jd(r); if (x && T(x, 'ini') === pIni && T(x, 'subfase') === pId) { await escribirFila(ctx, 'APIH_Hitos', r.id, 'p1.' + JSON.stringify(omit(x, 'subfase'))); nh++; } }
  });
  await escribirCmd(ctx, ir.lista, pIni, merge(i, { subfases: subs.filter(e => T(e, 'id') !== pId), actualizada: await ctx.hoy() }));
  await bitacora(ctx, pIni, 'Cambio', `Subfase eliminada: ${T(ex, 'nombre')} (${T(ex, 'fase')})${nh > 0 ? ` · ${nh} hitos quedan sin subfase` : ''}`);
  return { id: pId, hitos: nh };
}

export const hitos = {
  apih_hito_estado: cmdEscritura(async (ctx, a) => hitoEstado(ctx, a.p_id, bool(a.p_completado))),
  apih_guardar_hito: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, 'APIH_Hitos', a); return guardarHito(ctx, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}); }),
  apih_guardar_subfase: cmdEscritura(async (ctx, a) => guardarSubfase(ctx, a.p_ini, a.p_id ?? null, isObj(a.p_datos) ? a.p_datos : {}, isObj(a.p_antes) ? a.p_antes : undefined)),
  apih_eliminar_subfase: cmdEscritura(async (ctx, a) => eliminarSubfase(ctx, a.p_ini, a.p_id)),
};
export { jeq, isArr };
