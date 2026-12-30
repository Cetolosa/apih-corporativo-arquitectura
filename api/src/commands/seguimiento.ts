/* Seguimiento: apih_calculos, apih_mantener, apih_michelin_n, apih_aplicar_rag, apih_accion_recuperacion, apih_recordar_avance, apih_avance_auto, apih_actualizacion_semanal. */
import { T, arr, err, deny, noExiste, jeq, has, merge, num, rnd, txt, vacio, isObj, type Obj, isArr } from '../lib/j.js';
import { dia, fechaDe, fmtD, add } from '../lib/fecha.js';
import { randomBytes } from 'node:crypto';
import { Ctx, jd } from '../domain/ctx.js';
import { ventanas } from '../domain/plan.js';
import { bitacora, escribirCmd, escribirFila, escribirPlano, conInterno } from '../domain/pipeline.js';
import { calculosBase, capacidad, mision, personasDir, resumen } from './calculos.js';
import { hallazgos } from './hallazgos.js';
import { avisos } from './avisos.js';
import { cielo, MAX_CIELO } from './cielo.js';
import { cmdEscritura, cmdLectura, bool } from './tipos.js';
import { sinCambiosAjenos } from '../domain/concurrencia.js';

/** apih_calculos: todo lo derivado que muestra la SPA */
export async function calculos(ctx: Ctx): Promise<Obj> {
  const c = await calculosBase(ctx), h = await hallazgos(ctx, c);
  return { ...c, hallazgos: h.hallazgos, puntajes: h.puntajes, evm: h.evm, sem: h.sem, cambios: h.cambios, capacidad: await capacidad(ctx, c), notif: await avisos(ctx, c), resumen: await resumen(ctx, c), personas: await personasDir(ctx), mision: await mision(ctx, c) };
}

/** apih_michelin_n: estrellas que ha ganado un proyecto (0..3) */
export async function michelinN(ctx: Ctx, j: Obj, id: string, hoy: string, desv: number): Promise<number> {
  if ((T(j, 'tipo') ?? '') === 'Propuesta' || !['En curso', 'Finalizado'].includes(T(j, 'estado') ?? '')) return 0;
  const hs = (await ctx.uow.rows('APIH_Hitos')).map(r => jd(r)).filter((x): x is Obj => !!x && T(x, 'ini') === id)
    .sort((a, b) => ((T(a, 'fecha') ?? '') < (T(b, 'fecha') ?? '') ? -1 : (T(a, 'fecha') ?? '') > (T(b, 'fecha') ?? '') ? 1 : (T(a, 'id') ?? '') < (T(b, 'id') ?? '') ? -1 : 1));
  const cams = (await ctx.uow.rows('APIH_Cambios')).map(r => jd(r)).filter((x): x is Obj => !!x && T(x, 'ini') === id && T(x, 'estado') === 'Aprobado');
  const camF = cams.some(c => T(c, 'tipo') === 'Fecha'), camP = cams.some(c => T(c, 'tipo') === 'Presupuesto');
  const fases = await ctx.fases(false);
  const f1 = fases.find(f => hs.some(x => T(x, 'fase') === f));
  const g1 = f1 !== undefined ? hs.filter(x => T(x, 'fase') === f1) : hs.length ? [hs[0]] : [];
  const cumplido = (h: Obj) => T(h, 'completado') === 'true' && (vacio(h, 'fechaReal') || (fechaDe(h, 'fechaReal') !== null && fechaDe(h, 'fecha') !== null && fechaDe(h, 'fechaReal')! <= fechaDe(h, 'fecha')!) || camF);
  let n = 0;
  if (g1.length > 0) { n = 1; if (!g1.every(cumplido)) n = 0; }
  const ti = fechaDe(j, 'inicioPlan'), tf = fechaDe(j, 'finPlan');
  if (n >= 1 && ti !== null && tf !== null) {
    const mid = add(ti, Math.trunc((dia(tf) - dia(ti)) / 2));
    if (hoy >= mid) {
      const hm = hs.filter(x => fechaDe(x, 'fecha') !== null && fechaDe(x, 'fecha')! <= mid);
      if (hm.length > 0) { if (hm.every(cumplido)) n = 2; }
      else if (desv <= (await ctx.umbral(j, 'tolDesv'))) n = 2;
    }
  }
  if (n >= 2 && T(j, 'estado') === 'Finalizado' && num(j, 'avance') >= 100) {
    const todos = hs.every(cumplido);
    const res = num(j, 'beneficio') > 0 ? num(j, 'ahorroReal') > 0 : (T(j, 'resultadoNota') ?? '').trim().length >= 10;
    if (todos && res && (vacio(j, 'finReal') || tf === null || (fechaDe(j, 'finReal') !== null && fechaDe(j, 'finReal')! <= tf) || camF)
      && (!(num(j, 'presupuesto') > 0) || num(j, 'gastado') <= num(j, 'presupuesto') || camP)) n = 3;
  }
  return n;
}

const TIPS = ['Completa a tiempo la primera fase del proyecto (o su primer hito, si no usa fases).',
  'Sostén el ritmo hasta la mitad del plan: todos los hitos de la primera mitad cerrados a tiempo.',
  'Cierra el proyecto a tiempo, con todos los hitos completados, dentro del presupuesto y con resultado registrado (beneficio real o resultado alcanzado).'];

/** apih_mantener: escala decisiones vencidas y otorga estrellas Michelin */
export async function mantener(ctx: Ctx): Promise<Obj> {
  const hoy = await ctx.hoy(), cfg = await ctx.cfg(), per = await ctx.perfil();
  if (!per || (await ctx.soloLectura())) return { escaladas: 0, estrellas: [] };
  const esc = Math.round(await ctx.cfgNum('decEscalaDias'));
  let nesc = 0; const est: Obj[] = [];
  return conInterno(ctx, async () => {
    if (per.rol === 'admin') {
      for (const r of await ctx.uow.rows('APIH_Decisiones')) {
        const j = jd(r); if (!j) continue;
        const l = fechaDe(j, 'limite');
        if (T(j, 'estado') === 'Pendiente' && !vacio(j, 'limite') && l !== null && dia(hoy) - dia(l) > esc && vacio(j, 'escalada')) {
          await escribirFila(ctx, 'APIH_Decisiones', r.id, 'p1.' + JSON.stringify(merge(j, { escalada: hoy })));
          await bitacora(ctx, T(j, 'ini'), 'Decisión', `Decisión escalada a Administra: ${dia(hoy) - dia(l)} d de atraso · ${T(j, 'titulo') ?? ''}`);
          nesc++;
        }
      }
    }
    if ((T(cfg, 'cieloOn') ?? 'true') !== 'false') {
      const calc = (await calculosBase(ctx)).ini;
      for (const r of await ctx.uow.rows('APIH_Proyectos')) {
        let j = jd(r); if (!j) continue;
        if ((T(j, 'estado') ?? '') === 'Stand By' || (T(j, 'tipo') ?? '') === 'Propuesta' || !(await ctx.editaArea(r.area))) continue;
        const want = await michelinN(ctx, j, r.id, hoy, Math.round(Number(calc?.[r.id]?.desv ?? 0)));
        const have = Array.isArray(j.michelin) ? j.michelin.length : 0;
        if (want <= have) continue;
        for (let k = have + 1; k <= want; k++) j = merge(j, { michelin: [...(Array.isArray(j.michelin) ? j.michelin : []), { n: k, f: hoy }] });
        await escribirFila(ctx, 'APIH_Proyectos', r.id, 'p1.' + JSON.stringify(j));
        await bitacora(ctx, r.id, 'Comentario', `Estrella Michelin ${want} de 3 obtenida: ${TIPS[want - 1]}`);
        est.push({ id: r.id, titulo: T(j, 'titulo'), n: want });
      }
    }
    return { escaladas: nesc, estrellas: est };
  });
}

export async function aplicarRag(ctx: Ctx, id: string): Promise<Obj> {
  const ir = await ctx.puedeIni(id), i = jd(ir)!;
  const sug = (await calculosBase(ctx)).ini?.[id]?.rag?.rag as string | undefined;
  if (!sug) err(`no hay un RAG sugerido para ${id}`);
  await escribirCmd(ctx, ir.lista, id, merge(i, { rag: sug, actualizada: await ctx.hoy() }));
  await bitacora(ctx, id, 'Cambio', `RAG ${T(i, 'rag') ?? '—'} → ${sug} (sugerido por reglas automáticas)`);
  return { id, rag: sug };
}
export async function accionRecuperacion(ctx: Ctx, id: string): Promise<Obj> {
  if (!(await ctx.gobierna())) deny('solo quien gobierna crea acciones de comité');
  if (await ctx.soloLectura()) deny('en solo lectura no se registran acciones');
  const ir = await ctx.ini(id);
  if (!ir || !(await ctx.veArea(ir.area))) noExiste(`la iniciativa ${id} no existe`);
  const i = jd(ir!)!;
  const hoy = await ctx.hoy();
  const cr = (await ctx.uow.rows('APIH_Comites')).filter(r => jd(r) && T(jd(r)!, 'estado') === 'Programado' && (T(jd(r)!, 'fecha') ?? '') >= hoy)
    .sort((a, b) => ((T(jd(a)!, 'fecha') ?? '') < (T(jd(b)!, 'fecha') ?? '') ? -1 : (T(jd(a)!, 'fecha') ?? '') > (T(jd(b)!, 'fecha') ?? '') ? 1 : a.id < b.id ? -1 : 1))[0];
  if (!cr) err('no hay un comité programado de hoy en adelante: programa uno antes de crear la acción');
  const aid = 'ACC-' + randomBytes(2).toString('hex');
  const c = jd(cr)!;
  await escribirPlano(ctx, 'APIH_Comites', cr.id, merge(c, { acciones: [...arr(c.acciones), { id: aid, texto: `Plan de recuperación de cronograma: ${T(i, 'titulo')}`, resp: T(i, 'lider'), limite: add(hoy, 7), estado: 'Abierta', ini: id }] }));
  await bitacora(ctx, id, 'Cambio', `Acción de recuperación creada por el Reglas PMO en el comité ${cr.id} (${fmtD(T(c, 'fecha'))})`);
  return { id: aid, comite: cr.id, fecha: T(c, 'fecha') };
}
export async function recordarAvance(ctx: Ctx, id: string): Promise<Obj> {
  if (!(await ctx.gobierna())) deny('solo quien gobierna envía recordatorios');
  if (await ctx.soloLectura()) deny('en solo lectura no se registran acciones');
  const ir = await ctx.ini(id);
  if (!ir || !(await ctx.veArea(ir.area))) noExiste(`la iniciativa ${id} no existe`);
  const i = jd(ir)!;
  await bitacora(ctx, id, 'Comentario', `Recordatorio del Reglas PMO: solicitar actualización de avance a ${T(i, 'lider') ?? '—'}.`);
  return { id, lider: T(i, 'lider') };
}
export async function avanceAuto(ctx: Ctx, id: string): Promise<Obj> {
  const ir = await ctx.puedeIni(id), i = jd(ir)!;
  if (ir.lista !== 'APIH_Proyectos') err('el avance automático es de proyectos');
  await escribirCmd(ctx, ir.lista, id, merge(i, { avanceManual: null, actualizada: await ctx.hoy() }));
  await bitacora(ctx, id, 'Actualización', 'Avance: se usa el calculado');
  return { id };
}

export async function actualizacionSemanal(ctx: Ctx, id: string, datos: Obj | null, sinNovedades: boolean): Promise<Obj> {
  const hoy = await ctx.hoy(), ir = await ctx.puedeIni(id);
  if (ir.lista !== 'APIH_Proyectos') err('la actualización semanal es de proyectos');
  const i0 = jd(ir)!; let i = i0;
  const d = isObj(datos) ? datos : {};
  if (['Finalizado', 'Cancelado'].includes(T(i0, 'estado') ?? '')) err('el proyecto está cerrado');
  let texto: string;
  if (sinNovedades) texto = 'Actualización semanal: sin novedades, el proyecto sigue vigente';
  else {
    const avO = typeof i0.avance === 'number' ? i0.avance : 0;
    const da = T(d, 'avance') ?? '';
    if (!/^\d+(\.\d+)?$/.test(da) || Number(da) > 100) err('el avance va de 0 a 100', 'avance');
    const avN = Number(da);
    const ragN = txt(d, 'rag') ?? T(i0, 'rag');
    if (ragN !== null && !['Verde', 'Ámbar', 'Rojo'].includes(ragN)) err('la salud debe ser Verde, Ámbar o Rojo', 'rag');
    // campo ausente: se conserva; vacío explícito: borra
    const finN = has(d, 'finEst') ? txt(d, 'finEst') : T(i0, 'finEst');
    const libre = (k: string): string => (has(d, k) ? T(d, k) : T(i0, k)) ?? '';
    if (finN !== null && !/^\d{4}-\d{2}-\d{2}$/.test(finN)) err('fecha de fin estimado inválida', 'finEst');
    const diffs: string[] = [];
    if (avN !== avO) diffs.push(`Avance ${rnd(avO)}% → ${rnd(avN)}%`);
    if (ragN !== T(i0, 'rag')) diffs.push(`RAG ${T(i0, 'rag') ?? '—'} → ${ragN}`);
    if ((finN ?? '') !== (T(i0, 'finEst') ?? '')) diffs.push(`Fin estimado ${fmtD(T(i0, 'finEst'))} → ${fmtD(finN)}`);
    const patch: Obj = { rag: ragN, finEst: finN, logros: txt(d, 'logros') ?? T(i0, 'logros') ?? '', proximos: libre('proximos'), issue: libre('issue') };
    const est = arr(i0.est).filter((x: any) => String(x) !== 'all' && has(patch, String(x)) && has(i0, String(x)) && jeq(i0[String(x)], patch[String(x)]));
    i = merge(i, patch, { avanceManual: rnd(avN), est });
    texto = 'Actualización semanal' + (diffs.length ? ': ' + diffs.join('; ') : ': sin cambios de indicadores')
      + (txt(d, 'logros') !== null ? '. Logros: ' + T(d, 'logros') : '') + (txt(d, 'proximos') !== null ? '. Próximos: ' + T(d, 'proximos') : '') + (txt(d, 'issue') !== null ? '. Issue: ' + T(d, 'issue') : '');
  }
  i = merge(i, { actualizada: hoy, ultimoInforme: hoy });
  await escribirCmd(ctx, 'APIH_Proyectos', id, i);
  // foto semanal de la fase actual y de cada subfase
  i = jd(await ctx.uow.row('APIH_Proyectos', id))!;
  const w = (await ventanas(ctx, i, id, false)).find(x => T(x, 'fase') === T(i, 'fase'));
  const ef = typeof i.avance === 'number' ? i.avance : 0;
  const faseAv = w && T(w, 'unidades') === 'true' ? Number(w.avance) : rnd(ef);
  const snap: Obj = { ['F:' + T(i, 'fase')]: faseAv };
  const hitos = (await ctx.uow.rows('APIH_Hitos')).map(r => jd(r)).filter((x): x is Obj => !!x && T(x, 'ini') === id);
  for (const sf of arr(i.subfases)) {
    const hs = hitos.filter(h => T(h, 'subfase') === T(sf, 'id')), nh = hs.length, dn = hs.filter(h => T(h, 'completado') === 'true').length;
    snap['s:' + T(sf, 'id')] = nh > 0 ? rnd(dn / nh * 100) : 0;
  }
  const previas = arr(i.snapFase).filter((x: any) => x !== null && x !== undefined && String(Array.isArray(x) ? x[0] : '') !== hoy && Array.isArray(x) && x[0] != null);
  const todas = [...previas, [hoy, snap]].sort((a: any, b: any) => (String(a[0]) < String(b[0]) ? 1 : String(a[0]) > String(b[0]) ? -1 : 0)).slice(0, 26).reverse();
  i = merge(i, { snapFase: todas });
  await escribirCmd(ctx, 'APIH_Proyectos', id, i);
  await bitacora(ctx, id, 'Actualización', texto);
  return { id, avisos: [] };
}

export const seguimiento = {
  apih_calculos: cmdLectura(async ctx => calculos(ctx)),
  apih_cielo: cmdLectura(async (ctx, a) => {
    const f: Obj = isObj(a.p_filtros) ? a.p_filtros : {};
    if (!isArr(f.inis)) return cielo(ctx);
    const inis = [...new Set(f.inis.filter((v): v is string => typeof v === 'string' && v !== '' && v.length <= 100))];
    return cielo(ctx, { inis: inis.slice(0, MAX_CIELO), persona: typeof f.persona === 'string' ? f.persona.slice(0, 200) : '' });
  }),
  apih_mantener: cmdEscritura(async ctx => mantener(ctx)),
  apih_aplicar_rag: cmdEscritura(async (ctx, a) => aplicarRag(ctx, a.p_id)),
  apih_accion_recuperacion: cmdEscritura(async (ctx, a) => accionRecuperacion(ctx, a.p_id)),
  apih_recordar_avance: cmdEscritura(async (ctx, a) => recordarAvance(ctx, a.p_id)),
  apih_avance_auto: cmdEscritura(async (ctx, a) => avanceAuto(ctx, a.p_id)),
  apih_actualizacion_semanal: cmdEscritura(async (ctx, a) => { await sinCambiosAjenos(ctx, null, a); return actualizacionSemanal(ctx, a.p_id, a.p_datos ?? null, bool(a.p_sin_novedades)); }),
};
