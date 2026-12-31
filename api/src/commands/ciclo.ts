/* Ciclo de vida de una iniciativa: compuertas, aprobación de propuestas, cambio de fase/estado, reapertura, línea base, notas de fase. */
import { monedaDe } from '../domain/finanzas.js';
import { claveHito } from '../domain/identidad.js';
import { T, has, isArr, isObj, jeq, merge, omit, arr, objOr, rnd, err, deny, noExiste, num, vacio, type Obj, ApihError } from '../lib/j.js';
import { ISO, add, dia, fechaValida, fmtFecha, horaChile, iso } from '../lib/fecha.js';
import { Ctx, jd, objOf } from '../domain/ctx.js';
import { avanceCalc, avanceFila, distribuirFases, fasesError, fasesMaterializadas, hitosDe, ventanas } from '../domain/plan.js';
import { bitacora, conInterno, escribirCmd, escribirFila, siguiente } from '../domain/pipeline.js';
import { cmdEscritura, cmdLectura, bool, strOrNull } from './tipos.js';
import { compararConAntes, exigirSinCambios } from '../domain/concurrencia.js';

export const g = (t: string, falla: boolean): Obj => ({ t, ok: !falla });
const prod = (x: Obj): number | null => { const a = T(x, 'prob'), b = T(x, 'imp'); return a === null || b === null || isNaN(Number(a)) || isNaN(Number(b)) ? null : Number(a) * Number(b); };
const positivo = (j: Obj, k: string): boolean => typeof j[k] === 'number' && j[k] > 0;
const vacioT = (j: Obj, k: string): boolean => (T(j, k) ?? '') === '';

async function iniRow(ctx: Ctx, id: string, soloPropuesta = false): Promise<{ lista: string; j: Obj; row: any }> {
  const row = soloPropuesta ? await ctx.uow.row('APIH_Propuestas', id) : await ctx.ini(id);
  const j = jd(row);
  if (!row || !j) noExiste(soloPropuesta ? `la propuesta ${id} no existe` : `la iniciativa ${id} no existe`);
  return { lista: row!.lista, j: j!, row };
}

/** apih_compuertas: condiciones para mover una iniciativa a la fase `pHasta` (Finalizado se evalúa como Cierre) */
export async function compuertas(ctx: Ctx, id: string, pHasta: string): Promise<Obj[]> {
  const { lista, j } = await iniRow(ctx, id);
  const hoy = ctx.hoyReal, hasta = pHasta === 'Finalizado' ? 'Cierre' : pHasta;
  const umbral = await ctx.umbral(j, 'umbralCritico'), esProp = lista === 'APIH_Propuestas', fs = await ctx.fases(esProp);
  const hs = await hitosDe(ctx, id);
  const rs: Obj[] = [];
  for (const r of await ctx.uow.rowsDe1('APIH_Riesgos', id)) { const x = jd(r); if (x && T(x, 'ini') === id) rs.push(x); }
  const nHit = hs.length;
  const sinmit = rs.some(x => (T(x, 'estado') ?? '') !== 'Cerrado' && (prod(x) ?? -1) >= umbral && !/\S/.test(T(x, 'mit') ?? ''));
  const pos = (f: string | null): number | null => { const k = f === null ? -1 : fs.indexOf(f); return k >= 0 ? k + 1 : null; };
  const a = pos(T(j, 'fase')), b = pos(hasta);
  const out: Obj[] = [];
  if (hasta === 'Evaluación') {
    out.push(g('Problema/objetivo descrito', ((T(j, 'problema') ?? '') || (T(j, 'desc') ?? '')) === ''));
    out.push(g('Sponsor identificado', vacioT(j, 'sponsor')));
  }
  if (hasta === 'Caso de Negocio') {
    out.push(g('Sponsor identificado', vacioT(j, 'sponsor')));
    out.push(g('Evaluación de valor/esfuerzo completada', !(isObj(j.score) || (typeof j.score === 'number' && j.score !== 0))));
    out.push(g('Líder asignado', vacioT(j, 'lider')));
  }
  if (hasta === 'Aprobación') {
    out.push(g('Presupuesto estimado', !positivo(j, 'presupuesto')));
    out.push(g('Beneficio esperado', !(positivo(j, 'beneficio') || T(j, 'categoria') === 'Transversal')));
    out.push(g('Business case redactado', vacioT(j, 'bc')));
  }
  if (hasta === 'Ejecución') {
    out.push(g('Fechas plan definidas', vacioT(j, 'inicioPlan') || vacioT(j, 'finPlan')));
    out.push(g('Presupuesto asignado', !(positivo(j, 'presupuesto') || T(j, 'categoria') === 'Transversal')));
    out.push(g('Al menos 2 hitos planificados', nHit < 2));
    out.push(g('Riesgos críticos con plan de mitigación', sinmit));
    out.push(g('Líder asignado', vacioT(j, 'lider')));
  }
  if (hasta === 'Transición') {
    const todos = b === null || !hs.some(x => (pos(T(x, 'fase')) ?? 0) < b && (T(x, 'completado') ?? 'false') !== 'true');
    out.push(g('Hitos de las fases anteriores completados', !todos));
    out.push(g('Sin hitos vencidos', hs.some(x => (T(x, 'completado') ?? 'false') !== 'true' && T(x, 'fecha') !== null && T(x, 'fecha')! < hoy)));
    out.push(g('Riesgos críticos con plan de mitigación', sinmit));
  }
  if (!['Evaluación', 'Caso de Negocio', 'Aprobación', 'Ejecución', 'Transición', 'Cierre'].includes(hasta) && !esProp && b !== null && b > 1) {
    out.push(g('Fechas plan definidas', vacioT(j, 'inicioPlan') || vacioT(j, 'finPlan')));
    out.push(g('Líder asignado', vacioT(j, 'lider')));
  }
  if (b !== null && a !== null && b > a && hasta !== 'Transición') {
    const de = hs.filter(x => T(x, 'fase') === T(j, 'fase'));
    const pend = de.filter(x => (T(x, 'completado') ?? 'false') !== 'true').length;
    if (de.length > 0) out.push(g(pend > 0 ? `Hitos de la fase ${T(j, 'fase')} completados (faltan ${pend})` : `Hitos de la fase ${T(j, 'fase')} completados`, pend > 0));
  }
  if (hasta === 'Cierre') {
    const av = await avanceCalc(ctx, j, id);
    out.push(g('Avance al 100%', av < 100));
    out.push(g('Todos los hitos completados', hs.some(x => T(x, 'fase') !== 'Cierre' && (T(x, 'completado') ?? 'false') !== 'true')));
    out.push(g('Sin riesgos críticos abiertos', rs.some(x => (T(x, 'estado') ?? '') !== 'Cerrado' && (prod(x) ?? -1) >= umbral)));
  }
  return out;
}
/** apih_compuertas_aprobar */
export async function compuertasAprobar(ctx: Ctx, id: string): Promise<Obj[]> {
  const { j } = await iniRow(ctx, id, true);
  let hayDecision = false;
  for (const r of await ctx.uow.rowsDe1('APIH_Decisiones', id)) { const d = jd(r); if (d && T(d, 'ini') === id && T(d, 'tipo') === 'Iniciar' && T(d, 'estado') === 'Aprobada') hayDecision = true; }
  return [
    g('Propuesta en fase Aprobación', (T(j, 'fase') ?? '') !== 'Aprobación'),
    g('Sponsor identificado', vacioT(j, 'sponsor')),
    g('Líder asignado', vacioT(j, 'lider')),
    g('Presupuesto asignado', !positivo(j, 'presupuesto')),
    g('Business case redactado', vacioT(j, 'bc')),
    g('Decisión "Iniciar" aprobada en comité', !hayDecision),
  ];
}
export const faltanAprobar = async (ctx: Ctx, id: string) => (await compuertasAprobar(ctx, id)).filter(x => !x.ok).map(x => x.t as string);
export const faltanTransicion = async (ctx: Ctx, id: string, hasta: string) => (await compuertas(ctx, id, hasta)).filter(x => !x.ok).map(x => x.t as string);

/** apih_completitud: campos que faltan en la ficha (críticos, recomendados, opcionales) */
export function completitud(i: Obj, tieneHitos: boolean): Obj {
  const falta = (defs: [string, string][]) => defs.filter(([k]) => vacio(i, k)).map(([, n]) => n);
  const crit = falta([['sponsor', 'Sponsor'], ['lider', 'Líder'], ['area', 'Área'], ['prioridad', 'Prioridad'], ['inicioPlan', 'Inicio plan'], ['finPlan', 'Fin plan']]);
  const rec = falta([['presupuesto', 'Presupuesto'], ['beneficio', 'Beneficio'], ['desc', 'Descripción'], ['bc', 'Business case'], ['negocio', 'Resp. negocio']]);
  const opt = falta([['proveedor', 'Proveedor'], ['resumen', 'Resumen ejecutivo'], ['proximos', 'Próximos pasos']]);
  if (!tieneHitos) rec.push('Hitos');
  const tot = 6 * 3 + 5 * 2 + 3 + 2, got = tot - crit.length * 3 - rec.length * 2 - opt.length;
  return { crit, rec, opt, pct: Math.max(0, rnd((got / tot) * 100)) };
}

const FASES_PROP_DEF = ['Recepción', 'Evaluación', 'Caso de Negocio', 'Aprobación'], FASES_PRJ_DEF = ['Planificación', 'Ejecución', 'Transición', 'Cierre'];

/** Bitácora con id y hora fijos (la usa la aprobación) */
async function bitFija(ctx: Ctx, id: string, j: Obj): Promise<void> {
  await conInterno(ctx, async () => { await escribirFila(ctx, 'APIH_Bitacora', id, 'p1.' + JSON.stringify(j)); });
}
const idBit = (ctx: Ctx, suf: string): string => {
  const n = ctx.uow.now(), p = (x: number, w = 2) => String(x).padStart(w, '0');
  return 'BIT-' + p(n.getUTCFullYear() % 100) + p(n.getUTCMonth() + 1) + p(n.getUTCDate()) + p(n.getUTCHours()) + p(n.getUTCMinutes()) + p(n.getUTCSeconds()) + p(n.getUTCMilliseconds(), 3) + '000' + suf;
};

export async function aprobarPropuesta(ctx: Ctx, id: string, pNota = '', forzar = false): Promise<string> {
  const per = await ctx.perfil();
  if (!per) deny('sin perfil');
  const r = await ctx.uow.row('APIH_Propuestas', id);
  if (!r) noExiste(`la propuesta ${id} no existe`);
  if (!(await ctx.editaArea(r!.area))) deny(`sin permiso para aprobar en el área ${r!.area ?? '—'}`);
  const j = jd(r)!;
  if ((T(j, 'estado') ?? '') !== 'Vigente') err(`la propuesta no está Vigente (estado: ${T(j, 'estado') ?? '—'})`);
  const faltan = await faltanAprobar(ctx, id);
  let nota: string;
  if (faltan.length > 0) {
    if (!(forzar && per!.rol === 'admin')) err('compuertas incumplidas: ' + faltan.join(', '));
    nota = `[forzado: ${faltan.join(', ')}] ` + (pNota ?? '').trim();
  } else nota = (pNota ?? '').trim();
  const hoy = ctx.hoyReal, ts = horaChile(ctx.uow.now());
  return conInterno(ctx, async () => {
    const cfg = await ctx.cfg(), m = objOf(cfg.metodo);
    const fasesprop: string[] = isArr(m.fasesProp) ? m.fasesProp : FASES_PROP_DEF, fasesprj: string[] = isArr(m.fasesPrj) ? m.fasesPrj : FASES_PRJ_DEF;
    const autor = (per!.nombre ?? null) ?? per!.email;
    /* 1. proyecto nuevo */
    const nuevo = await siguiente(ctx, 'PRJ', 'APIH_Proyectos');
    let nj: Obj = merge(omit(j, 'proyecto', 'legacyId'), {
      id: nuevo, tipo: 'Proyecto', fase: 'Planificación', estado: 'En curso', rag: 'Verde', propuestaOrigen: id,
      creada: hoy, actualizada: hoy, faseDesde: hoy, avance: 0, hist: [[hoy, 0]], inicioReal: null, finReal: null, rec: null, estadoMotivo: '', estadoRev: null,
      origen: (T(j, 'origen') ?? '') !== '' ? T(j, 'origen') : 'usuario', finEst: j.finPlan === undefined ? null : j.finPlan, est: j.est !== undefined && j.est !== null ? j.est : [],
    });
    if (ISO.test(T(nj, 'inicioPlan') ?? '') && ISO.test(T(nj, 'finPlan') ?? '') && T(nj, 'finPlan')! >= T(nj, 'inicioPlan')!)
      nj = merge(nj, { fasesFechas: distribuirFases(T(nj, 'inicioPlan')!, T(nj, 'finPlan')!, await ctx.fases(false)) });
    await escribirFila(ctx, 'APIH_Proyectos', nuevo, 'p1.' + JSON.stringify(nj));
    /* 2. riesgos y hitos de la propuesta pasan al proyecto; las etapas de propuesta ya superadas se cierran */
    for (const lista of ['APIH_Riesgos', 'APIH_Hitos']) {
      for (const rec of await ctx.uow.rows(lista)) {
        const x = jd(rec);
        if (!x || T(x, 'ini') !== id) continue;
        let jr = merge(x, { ini: nuevo });
        if (lista === 'APIH_Hitos' && T(jr, 'fase') !== null && fasesprop.includes(T(jr, 'fase')!) && !(jr.completado === true)) jr = merge(jr, { completado: true, fechaReal: hoy });
        await escribirFila(ctx, lista, rec.id, 'p1.' + JSON.stringify(jr));
      }
    }
    /* 3. hitos de la plantilla del tipo para las fases del proyecto */
    if ((T(j, 'tipoIni') ?? '') !== '') {
      const tipo = arr(m.tipos).find(t => T(t, 'nombre') === T(j, 'tipoIni'));
      if (tipo) {
        const base = T(j, 'inicioPlan') ? T(j, 'inicioPlan')! : hoy;
        for (const h of arr(tipo.hitos)) {
          if (!fasesprj.includes(T(h, 'fase') ?? '')) continue;
          const dup = (await hitosDe(ctx, nuevo)).some(x => claveHito(x.nombre, x.fase) === claveHito(h.n, h.fase));
          if (dup) continue;
          const hn = await siguiente(ctx, 'HIT', 'APIH_Hitos');
          await escribirFila(ctx, 'APIH_Hitos', hn, 'p1.' + JSON.stringify({ id: hn, ini: nuevo, nombre: T(h, 'n'), fase: T(h, 'fase'), fecha: add(base, Number.parseInt(T(h, 'dias') ?? '0', 10) || 0), completado: false, fechaReal: null, resp: T(j, 'lider') ?? '' }));
        }
      }
    }
    const prj = jd(await ctx.uow.row('APIH_Proyectos', nuevo))!;
    await escribirFila(ctx, 'APIH_Proyectos', nuevo, 'p1.' + JSON.stringify(await avanceFila(ctx, prj, nuevo, hoy)));
    /* 4. dependencias que apuntaban a la propuesta ahora apuntan al proyecto */
    for (const lista of ['APIH_Proyectos', 'APIH_Propuestas']) {
      for (const rec of await ctx.uow.rows(lista)) {
        const x = jd(rec);
        if (!x || !isArr(x.deps) || !x.deps.some((d: any) => d === id)) continue;
        await escribirFila(ctx, lista, rec.id, 'p1.' + JSON.stringify(merge(x, { deps: x.deps.map((d: any) => (d === id ? nuevo : d)) })));
      }
    }
    /* 5. la propuesta se cierra como Aprobada */
    const pj = merge(jd(await ctx.uow.row('APIH_Propuestas', id))!, { estado: 'Aprobada', proyecto: nuevo, actualizada: hoy, estadoMotivo: nota, estadoRev: null });
    await escribirFila(ctx, 'APIH_Propuestas', id, 'p1.' + JSON.stringify(pj));
    /* 6. bitácora */
    const ba = idBit(ctx, 'a'), bb = idBit(ctx, 'b');
    await bitFija(ctx, ba, { id: ba, ts: hoy + 'T' + ts, tipo: 'Decisión', ini: id, autor, texto: 'Propuesta aprobada → proyecto ' + nuevo + (nota !== '' ? ' — ' + nota : ''), meta: null });
    await bitFija(ctx, bb, { id: bb, ts: hoy + 'T' + ts, tipo: 'Cambio', ini: nuevo, autor, texto: 'Proyecto creado desde la propuesta ' + id, meta: null });
    return nuevo;
  });
}

/** apih_plan_cambio_fase: cómo quedaría el plan al saltar a otra fase (vista previa y base de «reprogramar») */
export async function planCambioFase(ctx: Ctx, id: string, to: string): Promise<Obj | null> {
  const r = await ctx.uow.row('APIH_Proyectos', id);
  if (!r || !(await ctx.ve(r))) return null;
  const p = jd(r);
  if (!p) return null;
  if (['Finalizado', 'Cancelado'].includes(T(p, 'estado') ?? '')) return null;
  const fs = await ctx.fases(false), n = fs.length;
  const c0 = fs.indexOf(T(p, 'fase') ?? '\u0000'), x0 = fs.indexOf(to);
  if (c0 < 0 || x0 < 0 || x0 <= c0) return null;
  const c = c0 + 1, x = x0 + 1;
  const v = await ventanas(ctx, p, id, false);
  const old: Obj = {};
  for (const el of v) { if (el.ini == null || el.fin == null) return null; old[el.fase] = { ini: el.ini, fin: el.fin }; }
  const h = await ctx.hoy();
  const delta = dia(h) - dia(old[to].ini);
  const nu: Obj = {};
  for (let k = 1; k <= c - 1; k++) nu[fs[k - 1]] = old[fs[k - 1]];
  let fin_ = dia(h) - 1;
  for (let k = x - 1; k >= c; k--) {
    const f = fs[k - 1];
    if (k === c) nu[f] = { ini: old[f].ini, fin: iso(fin_) };
    else { nu[f] = { ini: iso(fin_), fin: iso(fin_) }; fin_--; }
  }
  let cur = dia(h);
  for (let k = x; k <= n; k++) { const f = fs[k - 1], dur = dia(old[f].fin) - dia(old[f].ini); nu[f] = { ini: iso(cur), fin: iso(cur + dur) }; cur += dur + 1; }
  const subs: Obj[] = [];
  for (const sf of arr(p.subfases)) {
    const k0 = fs.indexOf(T(sf, 'fase') ?? '\u0000'), w = nu[T(sf, 'fase') ?? ''];
    if (k0 < 0 || k0 + 1 < c || !w) continue;
    const k = k0 + 1;
    let a = dia(T(sf, 'inicio')!), b = dia(T(sf, 'fin')!);
    if (k >= x) { a += delta; b += delta; }
    if (a < dia(w.ini)) a = dia(w.ini);
    if (a > dia(w.fin)) a = dia(w.fin);
    if (b > dia(w.fin)) b = dia(w.fin);
    if (b < a) b = a;
    if (iso(a) !== T(sf, 'inicio') || iso(b) !== T(sf, 'fin')) subs.push({ id: T(sf, 'id'), inicio: iso(a), fin: iso(b), nombre: T(sf, 'nombre') });
  }
  const t = merge(p, { subfases: arr(p.subfases).map(s0 => { const m = subs.find(s => s.id === T(s0, 'id')); return m ? merge(s0, { inicio: m.inicio, fin: m.fin }) : s0; }) });
  const e = await fasesError(ctx, t, nu);
  const r0i = old[fs[0]].ini, r0f = old[fs[n - 1]].fin, r1i = nu[fs[0]].ini, r1f = nu[fs[n - 1]].fin;
  return {
    fases: nu, subs, error: e === '' ? null : e, hoy: h, ayer: iso(dia(h) - 1), delta, faseActual: T(p, 'fase'), destino: to,
    inicioDestinoPlan: old[to].ini, saltadas: x - c > 1, sigueFase: x < n, rango0: { ini: r0i, fin: r0f }, rango1: { ini: r1i, fin: r1f },
    resumen: `${to} empieza ${fmtFecha(h)}${delta !== 0 ? ` (${delta > 0 ? '+' : ''}${delta} d)` : ''}; fin ${fmtFecha(r0f)} → ${fmtFecha(r1f)}`,
  };
}

export async function transicion(ctx: Ctx, a: Obj): Promise<Obj> {
  const id = String(a.p_id ?? ''), pFase = strOrNull(a.p_fase), pEstado = strOrNull(a.p_estado);
  const per = await ctx.perfil();
  if (!per) deny('sin perfil');
  const hoy = ctx.hoyReal;
  const motivo = (a.p_motivo ?? '').toString().trim(), nota = (a.p_nota ?? '').toString().trim();
  const pRev = strOrNull(a.p_rev), forzar = bool(a.p_forzar), reprogramar = bool(a.p_reprogramar);
  if ((pFase === null) === (pEstado === null)) err('indica la fase o el estado (uno solo)');
  if (pRev !== null && !fechaValida(pRev)) err('fecha de revisión inválida', 'rev');
  const ir = await ctx.ini(id), i0 = jd(ir);
  if (!ir || !i0) noExiste(`la iniciativa ${id} no existe`, 'ini');
  if (!(await ctx.editaArea(ir!.area))) deny('sin permiso sobre el área de la iniciativa');
  let i: Obj = i0!;
  if (isObj(a.p_antes)) compararConAntes(i, a.p_antes, a.p_antes);   // la fase o el estado ya no son los que la persona veía
  const esProp = ir!.lista === 'APIH_Propuestas', prevE = T(i, 'estado'), prevF = T(i, 'fase');
  const fs = await ctx.fases(esProp), ult = fs[fs.length - 1];
  const final_ = esProp ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado'];
  if (prevE !== null && final_.includes(prevE)) err(`la ${esProp ? 'propuesta' : 'proyecto'} está en estado final (${prevE}); para retomarla usa «Reabrir»`);
  let hasta: string | null = null, necesitaMot = false, necesitaRev = false;
  if (pFase !== null) {
    if (prevE === 'Stand By') err('está en Stand By; reactívala antes de cambiar de fase', 'estado');
    if (!fs.includes(pFase)) err(`fase inválida (${pFase})`, 'fase');
    if (pFase === prevF) err(`ya está en la fase ${pFase}`, 'fase');
    hasta = pFase;
  } else {
    const permitidos = esProp ? ['Vigente', 'En espera', 'Stand By', 'Rechazada', 'Retirada'] : ['En curso', 'Pausado', 'Stand By', 'Cancelado', 'Finalizado'];
    if (pEstado === 'Aprobada') err('para aprobar una propuesta usa «Aprobar y crear proyecto»', 'estado');
    if (!permitidos.includes(pEstado!)) err(`estado inválido para ${esProp ? 'una propuesta' : 'un proyecto'} (${pEstado})`, 'estado');
    if (pEstado === prevE) err(`ya está en el estado ${pEstado}`, 'estado');
    necesitaMot = ['En espera', 'Pausado', 'Stand By', 'Rechazada', 'Retirada', 'Cancelado'].includes(pEstado!);
    necesitaRev = ['En espera', 'Pausado'].includes(pEstado!);
    if (necesitaMot && motivo === '') err(`indica el motivo del estado ${pEstado}`, 'motivo');
    if (necesitaRev && pRev === null) err('indica la fecha de revisión', 'rev');
    if (pEstado === 'Finalizado') {
      if (prevF !== ult) err(`un proyecto se finaliza desde su última fase (${ult})`, 'estado');
      hasta = 'Cierre';
    }
  }
  let forz = '';
  if (hasta !== null) {
    const faltan = await faltanTransicion(ctx, id, hasta);
    if (faltan.length > 0) {
      if (!(forzar && per!.rol === 'admin')) err('compuertas incumplidas: ' + faltan.join(', '));
      if (nota === '') err('indica el motivo del cambio forzado', 'nota');
      forz = ` (forzado: ${nota}; faltaba: ${faltan.join(', ')})`;
    }
  }
  return conInterno(ctx, async () => {
    if (pFase !== null) {
      if (reprogramar) {
        const pl = await planCambioFase(ctx, id, pFase);
        if (pl === null) err('el plan no se puede reprogramar en este cambio de fase', 'reprogramar');
        if (pl!.error != null) err('no se puede reprogramar el plan: ' + pl!.error, 'reprogramar');
        const sfs = arr(i.subfases).map(x => { const m = arr(pl!.subs).find(s => s.id === T(x, 'id')); return m ? merge(x, { inicio: m.inicio, fin: m.fin }) : x; });
        const vals = Object.values(pl!.fases) as Obj[];
        i = merge(i, { fasesFechas: pl!.fases, subfases: sfs, inicioPlan: vals.map(v => v.ini).sort()[0], finPlan: vals.map(v => v.fin).sort().slice(-1)[0] });
        await bitacora(ctx, id, 'Cambio', 'Plan reprogramado al cambiar de fase: ' + pl!.resumen);
      }
      i = merge(i, { fase: pFase, faseDesde: hoy, actualizada: hoy });
      if (!esProp && pFase === 'Ejecución') {
        if ((T(i, 'inicioReal') ?? '') === '') i = merge(i, { inicioReal: hoy });
        if (i.base === undefined || i.base === null) {
          if ((T(i, 'inicioPlan') ?? '') !== '' && (T(i, 'finPlan') ?? '') !== '') {
            const hs = (await hitosDe(ctx, id)).map(x => ({ id: T(x, 'id'), nombre: T(x, 'nombre'), fecha: T(x, 'fecha') }));
            i = merge(i, { base: { fecha: hoy, inicio: T(i, 'inicioPlan'), fin: T(i, 'finPlan'), pres: Number(T(i, 'presupuesto')) || 0, moneda: monedaDe(i), por: (per!.nombre ?? null) ?? per!.email, hitos: hs } });
            await bitacora(ctx, id, 'Cambio', `Línea base congelada · fin ${T(i, 'finPlan')} · ${hs.length} hitos`);
          }
        }
      }
      if (!esProp) i = await avanceFila(ctx, i, id, hoy);
      await bitacora(ctx, id, 'Cambio', `Cambio de fase: ${prevF} → ${pFase}${forz}`);
    } else {
      i = merge(i, { estado: pEstado, estadoMotivo: necesitaMot ? motivo : '', estadoRev: necesitaRev ? pRev : null, actualizada: hoy });
      if (pEstado === 'Finalizado') i = merge(i, { finReal: hoy });
      if (!esProp) i = await avanceFila(ctx, i, id, hoy);
      await bitacora(ctx, id, 'Cambio', `Estado: ${prevE} → ${pEstado}${motivo !== '' ? ' — ' + motivo : ''}${forz}`);
    }
    await escribirFila(ctx, ir!.lista, ir!.id, 'p1.' + JSON.stringify(i));
    return { fase: T(i, 'fase'), estado: T(i, 'estado'), avance: i.avance === undefined ? null : i.avance };
  });
}

/** apih_etapas: acciones disponibles para la iniciativa (mover de fase, cambiar estado) con sus compuertas */
export async function etapas(ctx: Ctx, id: string): Promise<Obj[]> {
  const { lista, j, row } = await iniRow(ctx, id);
  if (!(await ctx.ve(row))) noExiste(`la iniciativa ${id} no existe`);   // misma regla que la lectura
  const esProp = lista === 'APIH_Propuestas', fs = await ctx.fases(esProp), idx0 = fs.indexOf(T(j, 'fase') ?? '\u0000'), idx = idx0 >= 0 ? idx0 + 1 : null, ult = fs[fs.length - 1];
  const out: Obj[] = [];
  if ((T(j, 'estado') ?? '') && (esProp ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado']).includes(T(j, 'estado')!)) return out;
  if (T(j, 'estado') !== 'Stand By') {
    let k = 0;
    for (const f of fs) {
      k++;
      if (k !== idx) out.push({ id: 'f:' + f, g: 'Mover de fase', t: (idx !== null && k > idx ? 'Avanzar a ' : 'Volver a ') + f, kind: 'fase', to: f, gates: await compuertas(ctx, id, f) });
    }
    if (esProp && T(j, 'fase') === ult) out.push({ id: 'aprobar', g: 'Mover de fase', t: 'Aprobar y crear proyecto', kind: 'aprobar', gates: await compuertasAprobar(ctx, id) });
    if (!esProp && T(j, 'fase') === ult) out.push({ id: 'e:Finalizado', g: 'Mover de fase', t: 'Finalizar proyecto', kind: 'estado', estado: 'Finalizado', gates: await compuertas(ctx, id, 'Cierre'), motivo: false, rev: false });
  }
  const est = esProp ? ['Vigente', 'En espera', 'Stand By', 'Rechazada', 'Retirada'] : ['En curso', 'Pausado', 'Stand By', 'Cancelado'];
  const etiq: Record<string, string> = { Pausado: 'Pausar', 'En espera': 'Poner en espera', 'Stand By': 'Dejar en Stand By', Cancelado: 'Cancelar proyecto', Rechazada: 'Rechazar propuesta', Retirada: 'Retirar propuesta', 'En curso': 'Reactivar proyecto', Vigente: 'Reactivar propuesta' };
  for (const e of est) {
    if (e === T(j, 'estado')) continue;
    out.push({ id: 'e:' + e, g: 'Cambiar estado', t: etiq[e] ?? e, kind: 'estado', estado: e, gates: [], motivo: ['En espera', 'Pausado', 'Stand By', 'Rechazada', 'Retirada', 'Cancelado'].includes(e), rev: ['En espera', 'Pausado'].includes(e) });
  }
  return out;
}

export async function reabrir(ctx: Ctx, id: string, pNota: string): Promise<Obj> {
  const per = await ctx.perfil();
  if (!per) deny('sin perfil');
  const nota = (pNota ?? '').toString().trim();
  if (nota === '') err('indica el motivo de la reapertura', 'nota');
  const ir = await ctx.ini(id), i0 = jd(ir);
  if (!ir || !i0) noExiste(`la iniciativa ${id} no existe`, 'ini');
  const prev = T(i0!, 'estado'), esProp = ir!.lista === 'APIH_Propuestas', hoy = ctx.hoyReal;
  if (esProp && !['Rechazada', 'Retirada'].includes(prev ?? '')) err(`solo se reabren propuestas Rechazadas o Retiradas (estado: ${prev})`);
  if (!esProp && !['Finalizado', 'Cancelado'].includes(prev ?? '')) err(`solo se reabren proyectos cerrados (estado: ${prev})`);
  if (!esProp && per!.rol !== 'admin') deny('solo Administra puede reabrir un proyecto cerrado');
  if (!(await ctx.editaArea(ir!.area))) deny('sin permiso sobre el área de la iniciativa');
  return conInterno(ctx, async () => {
    let i = merge(i0!, { estado: esProp ? 'Vigente' : 'En curso', estadoMotivo: '', estadoRev: null, actualizada: hoy });
    if (!esProp) i = await avanceFila(ctx, merge(i, { finReal: null }), ir!.id, hoy);
    await escribirFila(ctx, ir!.lista, ir!.id, 'p1.' + JSON.stringify(i));
    await bitacora(ctx, id, 'Cambio', (esProp ? 'Propuesta reabierta' : 'Proyecto reabierto') + ` (era ${prev}): ${nota}`);
    return { estado: T(i, 'estado') };
  });
}

export async function notaFase(ctx: Ctx, pIni: string, pFase: string, pNota: string, antes?: Obj): Promise<Obj> {
  const ir = await ctx.puedeIni(pIni), i = jd(ir)!;
  const nota = (pNota ?? '').toString().trim();
  if (!(await ctx.fases(ir.lista === 'APIH_Propuestas')).includes(pFase ?? '')) err('elige la fase', 'fase');
  if ([...nota].length > 500) err('la nota no puede superar 500 caracteres', 'nota');
  if (antes) compararConAntes({ nota: objOr(i.faseNota)[pFase] ?? '' }, antes, { nota });
  let fn = omit(objOr(i.faseNota), pFase);
  if (nota !== '') fn = merge(fn, { [pFase]: nota });
  await escribirCmd(ctx, ir.lista, pIni, merge(i, { faseNota: fn, actualizada: await ctx.hoy() }));
  await bitacora(ctx, pIni, 'Cambio', `Nota de fase ${pFase}${nota !== '' ? ' actualizada' : ' eliminada'}`);
  return { id: pIni };
}

export async function congelarBase(ctx: Ctx, id: string, rebase: boolean): Promise<Obj> {
  const per = await ctx.perfil();
  if (!per) deny('sin perfil');
  const hoy = await ctx.hoy();
  const r = await ctx.uow.row('APIH_Proyectos', id);
  if (!r) noExiste(`el proyecto ${id} no existe`);
  if ((await ctx.soloLectura()) || !(await ctx.editaArea(r!.area))) deny('tu rol no permite editar');
  if (rebase && per!.rol !== 'admin') deny('solo Administra reemplaza la línea base');
  let j = jd(r)!;
  if ((T(j, 'tipo') ?? '') === 'Propuesta') err('una propuesta no tiene línea base');
  if (vacio(j, 'inicioPlan') || vacio(j, 'finPlan')) err('define inicio y fin plan primero');
  if (isObj(j.base) && !rebase) err('el proyecto ya tiene línea base');
  const hs = (await hitosDe(ctx, id)).sort((a, b) => ((T(a, 'fecha') ?? '') < (T(b, 'fecha') ?? '') ? -1 : (T(a, 'fecha') ?? '') > (T(b, 'fecha') ?? '') ? 1 : (T(a, 'id') ?? '') < (T(b, 'id') ?? '') ? -1 : 1)).map(h => ({ id: T(h, 'id'), nombre: T(h, 'nombre'), fecha: T(h, 'fecha') }));
  const b = { fecha: hoy, inicio: j.inicioPlan ?? null, fin: j.finPlan ?? null, pres: num(j, 'presupuesto'), moneda: monedaDe(j), por: per!.nombre ? per!.nombre : per!.email, hitos: hs };
  if (isObj(j.base) && rebase) j = merge(j, { baseHist: [...arr(j.baseHist), j.base] });
  j = merge(j, { base: b });
  await conInterno(ctx, () => escribirFila(ctx, 'APIH_Proyectos', id, 'p1.' + JSON.stringify(j)));
  await bitacora(ctx, id, 'Cambio', (rebase ? 'Línea base reemplazada' : 'Línea base congelada') + ` · fin ${fmtFecha(String(b.fin))} · presupuesto ${b.pres} · ${hs.length} hitos`);
  return (await ctx.veMontos()) ? b : omit(b, 'pres');   // la base se guarda completa; la respuesta respeta el permiso de montos
}

/** apih_fases_fechas: fija las fechas explícitas de cada fase (las valida el servidor) y recalcula el rango plan */
export async function fasesFechas(ctx: Ctx, id: string, pFf: Obj | null, antes?: Obj): Promise<Obj> {
  if ((await ctx.rol()) === null) deny('sin perfil');
  const ir = await ctx.uow.row('APIH_Proyectos', id), j0 = jd(ir);
  if (!ir || !j0) noExiste(`el proyecto ${id} no existe`, 'ini');
  if (!(await ctx.editaArea(ir!.area))) deny('sin permiso para editar este proyecto');
  let i: Obj = j0!;
  const fs = await ctx.fases(false), hoy = await ctx.hoy();
  const ff = pFf ?? (await fasesMaterializadas(ctx, i, id));
  if (ff === null) err('define el inicio y el fin plan (o al menos un hito) para fijar las fases', 'fasesFechas');
  const e = await fasesError(ctx, i, ff!);
  if (e !== '') err(e, 'fasesFechas');
  const limpio: Obj = {}; let txt = '';
  for (const f of fs) { const x = ff![f] as Obj; limpio[f] = { ini: T(x, 'ini'), fin: T(x, 'fin') }; txt += (txt === '' ? '' : ' · ') + f + ' ' + T(x, 'ini') + ' → ' + T(x, 'fin'); }
  const ini = Object.values(limpio).map(v => (v as Obj).ini as string).filter(x => x != null), fin = Object.values(limpio).map(v => (v as Obj).fin as string).filter(x => x != null);
  const ri = ini.length ? ini.reduce((a, b) => (b < a ? b : a)) : null, rf = fin.length ? fin.reduce((a, b) => (b > a ? b : a)) : null;
  if (antes && pFf) {
    // lo que se veía al abrir: fechas de las fases y rango plan. Si ya está como se quiere dejar, no hay conflicto.
    const de = (j: Obj): Obj => ({ f: j.fasesFechas, i: j.inicioPlan, t: j.finPlan });
    exigirSinCambios(de(j0!), de(antes), de({ fasesFechas: limpio, inicioPlan: ri, finPlan: rf }), 'fasesFechas');
  }
  i = merge(i, { fasesFechas: limpio, inicioPlan: ri, finPlan: rf, actualizada: hoy });
  await conInterno(ctx, () => escribirFila(ctx, ir!.lista, ir!.id, 'p1.' + JSON.stringify(i)));
  await bitacora(ctx, id, 'Cambio', `Fechas de las fases: ${txt} (plan ${ri} → ${rf})`);
  return { fasesFechas: limpio, inicioPlan: ri, finPlan: rf };
}

export const ciclo = {
  apih_etapas: cmdLectura(async (ctx, a) => etapas(ctx, a.p_id)),
  apih_plan_cambio_fase: cmdLectura(async (ctx, a) => planCambioFase(ctx, a.p_id, a.p_to)),
  apih_aprobar_propuesta: cmdEscritura(async (ctx, a) => aprobarPropuesta(ctx, a.p_id, a.p_nota ?? '', bool(a.p_forzar))),
  apih_transicion: cmdEscritura(async (ctx, a) => transicion(ctx, a)),
  apih_reabrir: cmdEscritura(async (ctx, a) => reabrir(ctx, a.p_id, a.p_nota)),
  apih_nota_fase: cmdEscritura(async (ctx, a) => notaFase(ctx, a.p_ini, a.p_fase, a.p_nota, isObj(a.p_antes) ? a.p_antes : undefined)),
  apih_fases_fechas: cmdEscritura(async (ctx, a) => fasesFechas(ctx, a.p_id, isObj(a.p_ff) ? a.p_ff : null, isObj(a.p_antes) ? a.p_antes : undefined)),
  apih_congelar_base: cmdEscritura(async (ctx, a) => congelarBase(ctx, a.p_id, bool(a.p_rebase))),
};
export { ApihError, jeq, has };
