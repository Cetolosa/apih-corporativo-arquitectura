/* «Cielo» (tenedores semanales, rachas e insignias) y «Siguientes pasos»: apih_cielo*, apih_pasos. */
import { T, arr, num, vacio, cut, isObj, rnd, type Obj } from '../lib/j.js';
import { dia, iso, fechaDe, fzd } from '../lib/fecha.js';
import { CFG_DEF, Ctx, jd } from '../domain/ctx.js';
import { vis, en, regs, porId, lectorDeListas, type Reg } from '../domain/lectura.js';
import type { Row } from '../store/types.js';
import { pctCartera } from './tenedores.js';
import { calculosBase, fasesActivas } from './calculos.js';
import { cat } from './hallazgos.js';
import { impBase, ajDe, clamp100 } from './ajustes.js';

export const lunes = (d: string): string => iso(dia(d) - ((dia(d) + 3) % 7));
const dow = (d: string): number => (dia(d) + 4) % 7; // 0 = domingo
export const mas = (d: string, n: number): string => iso(dia(d) + n);
export type Cx = { bit: Record<string, [string, string][]>; hit: Record<string, Obj[]>; cmp: Record<string, Obj[]>; cam: Record<string, Obj[]>; rsk: Record<string, Obj[]> };
const g = <K>(m: Record<string, K[]>, k: string): K[] => m[k] ?? [];

/** apih_cielo_avance_en: avance registrado en el historial hasta una fecha */
function avanceEn(j: Obj, d: string): number {
  let v = 0;
  if (Array.isArray(j.hist)) for (const h of j.hist) if (Array.isArray(h) && String(h[0] ?? '').slice(0, 10) <= d) { const x = h[1] === '' || h[1] == null ? 0 : Number(h[1]); v = isNaN(x) ? 0 : x; }
  return v;
}
/** Solo el informe de avance (apih_actualizacion_semanal) cuenta como actualización de la semana; editar la ficha o marcar un hito no. */
export const informeSemanal = (j: Obj): boolean => T(j, 'tipo') === 'Actualización' && /^Actualización semanal/.test(T(j, 'texto') ?? '');
/** apih_cielo_act: ¿hubo informe de avance real o «sin novedades» esa semana? */
function act(cx: Cx, id: string, w: string): 'real' | 'nc' | null {
  const e = mas(w, 6);
  let real = false, nc = false;
  for (const [d, k] of g(cx.bit, id)) { if (d < w || d > e) continue; if (k === 'nc') nc = true; else real = true; }
  return real ? 'real' : nc ? 'nc' : null;
}
function avanzo(cx: Cx, j: Obj, id: string, w: string): boolean {
  const e = mas(w, 6);
  if (avanceEn(j, e) > avanceEn(j, mas(w, -1))) return true;
  for (const h of g(cx.hit, id)) if (T(h, 'completado') === 'true' && !vacio(h, 'fechaReal') && T(h, 'fechaReal')! >= w && T(h, 'fechaReal')! <= e) return true;
  return false;
}
function sinAvance(cx: Cx, j: Obj, id: string, w: string): boolean {
  if (num(j, 'avance') >= 100 && !g(cx.hit, id).some(h => T(h, 'completado') !== 'true')) return false;
  for (let k = 0; k < 3; k++) { const ww = mas(w, -7 * k); if (avanzo(cx, j, id, ww) || act(cx, id, ww) === null) return false; }
  return true;
}
/** Fases que entran a Mi cocina: las activas y «Cierre» mientras el proyecto siga «En curso» */
const faseCocina = (j: Obj, activas: string[]): boolean => en(T(j, 'fase'), activas) || (T(j, 'fase') === 'Cierre' && T(j, 'estado') === 'En curso');
/** Proyectos cuyos tenedores se cuentan: ni propuestas, ni terminados o en pausa, en fase de cocina */
export const enCartera = (j: Obj, activas: string[]): boolean => {
  const fase = T(j, 'fase');
  return !((T(j, 'tipo') ?? '') === 'Propuesta' || en(T(j, 'estado'), ['Finalizado', 'Cancelado', 'Stand By']) || (fase !== null && !faseCocina(j, activas)));
};
function impecable(cx: Cx, j: Obj, id: string): boolean {
  return (T(j, 'tipo') ?? '') !== 'Propuesta' && T(j, 'estado') === 'Finalizado' && num(j, 'avance') >= 100
    && !g(cx.hit, id).some(h => T(h, 'completado') !== 'true') && g(cx.rsk, id).length === 0
    && (vacio(j, 'finReal') || vacio(j, 'finPlan') || T(j, 'finReal')! <= T(j, 'finPlan')! || g(cx.cam, id).some(c => T(c, 'estado') === 'Aprobado' && T(c, 'tipo') === 'Fecha'));
}
export const lleno = (o: Obj | null): boolean | null => {
  if (!o) return null;
  const v = ['dia', 'hit', 'cmp', 'rsk', 'gob'].map(k => o[k]);
  return !v.includes('off') && v.includes('on');
};
const histOk = (o: Obj): boolean => !(o.dia === 'off' || o.hit === 'off' || o.cmp === 'off');

export async function estrellas(ctx: Ctx, cx: Cx, j: Obj, id: string, w: string, hoy: string, ci: Obj | undefined): Promise<Obj> {
  const cur = w === lunes(hoy), e = cur ? hoy : mas(w, 6);
  const hs = g(cx.hit, id), cs = g(cx.cmp, id), cam = g(cx.cam, id), rs = g(cx.rsk, id);
  const a = act(cx, id, w);
  let d = a === 'real', tope = false;
  if (a === 'nc') d = !(act(cx, id, mas(w, -7)) === 'nc' && act(cx, id, mas(w, -14)) === 'nc');
  if (d && sinAvance(cx, j, id, w)) { d = false; tope = true; }
  const o: Obj = { dia: d ? 'on' : 'off' };
  const expl = cam.some(c => T(c, 'estado') !== 'Rechazado' && T(c, 'tipo') === 'Fecha' && (T(c, 'creada') ?? '') <= e);
  const hv = hs.filter(h => !vacio(h, 'fecha') && T(h, 'fecha')! < e && !(T(h, 'completado') === 'true' && (T(h, 'fechaReal') ?? '') <= e)).length;
  o.hit = hs.length === 0 ? 'na' : hv === 0 || expl ? 'on' : 'off';
  const w6 = mas(w, 6);
  const vivosC = cs.filter(c => T(c, 'estado') !== 'Cancelado' && (T(c, 'creada') ?? '') <= w6);
  const cv = vivosC.filter(c => !vacio(c, 'limite') && T(c, 'limite')! < e && !(T(c, 'estado') === 'Cumplido' && (T(c, 'fechaReal') ?? '') <= e)).length;
  o.cmp = vivosC.length === 0 ? 'na' : cv === 0 ? 'on' : 'off';
  if (cur) {
    o.rsk = rs.length === 0 ? 'na' : rs.some(r => (!vacio(r, 'fRev') && T(r, 'fRev')! < hoy) || (r._crit === true && vacio(r, 'mit'))) ? 'off' : 'on';
    const tol = await ctx.umbral(j, 'tolDesv');
    const fuera = ci?.forecast != null && !vacio(j, 'finPlan') && Math.round(Number(ci?.desv ?? 0)) > tol;
    o.gob = fuera && !cam.some(c => T(c, 'estado') !== 'Rechazado') ? 'off' : 'on';
  } else { o.rsk = 'na'; o.gob = 'na'; }
  return { ...o, tope };
}

/** apih_pasos: «Siguientes pasos» por proyecto */
async function pasos(ctx: Ctx, calc: Obj, cx: Cx, mp: Record<string, Obj>, proy: Obj, hoy: string): Promise<Obj> {
  const hd = hoy, out: Obj = {}, activas = await fasesActivas(ctx);
  for (const k of Object.keys(mp)) {
    const j = mp[k], esProp = T(j, 'tipo') === 'Propuesta';
    if (en(T(j, 'estado'), esProp ? ['Aprobada', 'Rechazada', 'Retirada'] : ['Finalizado', 'Cancelado'])) continue;
    const vivo = T(j, 'estado') !== null && T(j, 'estado') !== 'Stand By';
    const a: Obj[] = [];
    const abiertos = g(cx.hit, k).filter(h => T(h, 'completado') !== 'true' && (T(h, 'fecha') ?? '') !== '').sort((p, q) => (T(p, 'fecha')! < T(q, 'fecha')! ? -1 : T(p, 'fecha')! > T(q, 'fecha')! ? 1 : 0));
    for (const x of abiertos) {
      const f = T(x, 'fecha')!, hid = T(x, 'id');
      if (f < hd) a.push({ k: cat(k, ':hv', hid), u: 0, tipo: 'Hito vencido', t: cat('Cierra o reprograma «', T(x, 'nombre'), '»'), por: `Venció hace ${dia(hd) - dia(f)} d. Mientras siga abierto, el indicador de Hitos queda en rojo.`, prot: 'Hitos', btn: 'Editar hito', act: 'edit', d: { t: 'hito', id: hid }, f, nr: { h: hid } });
      else if (f === hd) a.push({ k: cat(k, ':hh', hid), u: 0, tipo: 'Hito', t: cat('Marca «', T(x, 'nombre'), '» como cumplido'), por: 'Vence hoy.', prot: 'Hitos', btn: 'Marcar cumplido', act: 'hitotoggle', d: { id: hid }, f, nr: { h: hid } });
    }
    for (const x of abiertos.filter(h => T(h, 'fecha')! > hd && dia(T(h, 'fecha')!) - dia(hoy) <= 7).slice(0, 3)) {
      const f = T(x, 'fecha')!, hid = T(x, 'id');
      a.push({ k: cat(k, ':hs', hid), u: 1, tipo: 'Hito', t: cat('Prepara «', T(x, 'nombre'), '» (', fzd(f, hoy), ')'), por: `Vence en ${dia(f) - dia(hoy)} d${(T(x, 'resp') ?? '') !== '' ? ' · ' + T(x, 'resp') : ''}.`, prot: 'Hitos', btn: 'Ver hito', act: 'sel', d: { t: 'hito', id: hid }, f, nr: { h: hid } });
    }
    if (vivo && faseCocina(j, activas) && !esProp && proy[k]?.st?.dia === 'off') {
      const dw = dow(hoy);
      a.push({ k: k + ':dia', u: dw >= 5 || dw === 0 ? 0 : 1, tipo: 'Tenedor «Al día»', t: 'Registra la actualización semanal',
        por: proy[k]?.tope === true ? 'Llevas 3 semanas actualizando sin avance real: sube el % de avance o cierra un hito y se enciende.' : 'Actualiza el proyecto esta semana (avance, logros o próximos pasos).',
        prot: 'Al día', btn: 'Actualizar', act: 'wk', d: { id: k }, f: hd });
    }
    for (const x of g(cx.rsk, k).slice().sort((p, q) => ((T(p, 'id') ?? '') < (T(q, 'id') ?? '') ? -1 : 1))) {
      const rid = T(x, 'id') ?? '', rr = calc.riesgos?.[rid], ex = Number(rr?.expo ?? 0), nv = rr?.nivel, fr = T(x, 'fRev') ?? '', mit = (T(x, 'mit') ?? '').trim();
      if (x._crit === true && mit === '')
        a.push({ k: cat(k, ':rm', rid), u: 0, tipo: 'Riesgo crítico', t: cat('Define la mitigación de «', T(x, 'desc'), '»'), por: `Crítico (${ex}) sin plan de mitigación: el indicador de Riesgos queda en rojo y se bloquean compuertas.`, prot: 'Riesgos', btn: 'Editar riesgo', act: 'edit', d: { t: 'risk', id: rid }, f: hd });
      else if (fr !== '' && fr < hd)
        a.push({ k: cat(k, ':rv', rid), u: 0, tipo: 'Riesgo', t: cat('Revisa el riesgo «', T(x, 'desc'), '»'), por: `La revisión venció el ${fzd(fr, hoy)}. Mientras no se revise, el indicador de Riesgos queda en rojo.`, prot: 'Riesgos', btn: 'Editar riesgo', act: 'edit', d: { t: 'risk', id: rid }, f: fr });
      else if (fr !== '' && fechaDe(x, 'fRev') !== null && dia(fechaDe(x, 'fRev')!) - dia(hoy) <= 7)
        a.push({ k: cat(k, ':rs', rid), u: fr === hd ? 0 : 1, tipo: 'Riesgo ' + (nv?.n ?? '').toLowerCase(), t: cat('Prepara la revisión de «', T(x, 'desc'), '» (', fzd(fr, hoy), ')'),
          por: `${nv?.n ?? ''} (${ex})${mit !== '' ? '. Mitigación: ' + cut(T(x, 'mit'), 90) : '.'}`, prot: 'Riesgos', btn: 'Abrir riesgo', act: 'sel', d: { t: 'risk', id: rid }, f: fr });
    }
    for (const x of g(cx.cmp, k).slice().sort((p, q) => ((T(p, 'id') ?? '') < (T(q, 'id') ?? '') ? -1 : 1))) {
      const l = T(x, 'limite') ?? '';
      if (['Cumplido', 'Cancelado'].includes(T(x, 'estado') ?? '') || l === '' || fechaDe(x, 'limite') === null || dia(fechaDe(x, 'limite')!) - dia(hoy) > 7) continue;
      const tx = (T(x, 'texto') ?? '') !== '' ? T(x, 'texto') : (T(x, 'titulo') ?? '') !== '' ? T(x, 'titulo') : 'compromiso';
      a.push({ k: cat(k, ':c', T(x, 'id')), u: l <= hd ? 0 : 1, tipo: 'Compromiso', t: (l < hd ? 'Cumple el compromiso vencido «' : 'Cumple «') + cut(tx, 70) + '»',
        por: `${l < hd ? 'Venció el ' : 'Vence el '}${fzd(l, hoy)}${(T(x, 'resp') ?? '') !== '' ? ' · ' + T(x, 'resp') : ''}.`, prot: 'Compromisos', btn: 'Ver compromisos', act: 'go', d: { v: 'compromisos' }, f: l });
    }
    const ff = await ctx.fases(esProp), fase = T(j, 'fase'), ix = fase === null ? -1 : ff.indexOf(fase);
    if (ix >= 0 && ix < ff.length - 1) {
      const nx = ff[ix + 1], falta = arr(calc.ini?.[k]?.sig).filter((x: Obj) => x.ok !== true);
      if (falta.length === 0) a.push({ k: k + ':adv', u: 0, tipo: 'Compuerta', t: 'Avanza a ' + nx, por: 'Se cumplen todas las condiciones de la compuerta.', prot: 'Compuerta', btn: 'Avanzar', act: 'advance', d: { id: k }, f: hd, nr: { fase } });
      else {
        const vfin = T(arr(calc.ini?.[k]?.ventanas).find((v: Obj) => T(v, 'fase') === fase) ?? {}, 'fin');
        const cerca = (vfin ?? '') !== '' && fechaDe({ v: vfin }, 'v') !== null && dia(vfin!) - dia(hoy) <= 7;
        let kk = 0;
        for (const x of falta.filter((y: Obj) => !/^Hitos de la fase/.test(T(y, 't') ?? ''))) {
          const t = T(x, 't') ?? '';
          a.push({ k: `${k}:g${kk}`, u: cerca ? 1 : 2, tipo: 'Compuerta', t: `Para pasar a ${nx}: ${t.slice(0, 1).toLowerCase()}${t.slice(1)}`,
            por: `Condición pendiente de la compuerta${(vfin ?? '') !== '' ? '; la fase ' + fase + ' cierra el ' + fzd(vfin, hoy) : ''}.`, prot: 'Compuerta', btn: esProp ? 'Editar propuesta' : 'Editar proyecto', act: 'edit', d: { t: 'ini', id: k }, f: hd, nr: { fase } });
          kk++;
        }
      }
    }
    out[k] = a.map((x, i) => ({ x, i })).sort((p, q) => p.x.u - q.x.u || (p.x.f < q.x.f ? -1 : p.x.f > q.x.f ? 1 : 0) || p.i - q.i).map(z => z.x);
  }
  return out;
}

export interface PedidoCielo { inis: string[]; persona: string }
export const MAX_CIELO = 200;

/** Lector acotado: los proyectos de las personas (la que llama y la que se está mirando), las iniciativas pedidas y lo que cuelga
 * de ellos, más lo que las insignias de quien llama cuentan en otras iniciativas. null = el almacén no puede; se lee todo. */
async function lectorCielo(ctx: Ctx, me: string | null, pide: PedidoCielo): Promise<typeof vis | null> {
  const personas = [...new Set([me, pide.persona || null].filter((x): x is string => !!x))];
  const c = await ctx.uow.backend.candidatosCielo?.(me ?? '', personas, pide.inis);
  if (!c) return null;
  const listas: Record<string, Reg[]> = {};
  // una consulta a la vez: van dentro de la transacción de la solicitud
  const juntar = async (l: string, propias: string[] = []) => {
    const filas: Row[] = [];
    await ctx.uow.precargarHijas(l, c.inis);
    for (const i of c.inis) filas.push(...await ctx.uow.rowsDe1(l, i));
    if (propias.length) filas.push(...await ctx.uow.porIds(l, propias));
    listas[l] = porId(await regs(ctx, l, filas));
  };
  await ctx.uow.precargarHijas('APIH_Decisiones', c.inis);   // las miran las compuertas
  await juntar('APIH_Hitos');
  await juntar('APIH_Riesgos');
  await juntar('APIH_Cambios', c.cambios);
  await juntar('APIH_Compromisos', c.compromisos);
  await juntar('APIH_Bitacora', c.bitacora);
  for (const l of ['APIH_Proyectos', 'APIH_Propuestas']) listas[l] = porId(await regs(ctx, l, await ctx.uow.porIds(l, c.inis)));
  return lectorDeListas(listas);
}

/** apih_cielo. Con `pide`, solo lo de esas iniciativas y personas, leído por código: cada dato sale igual que en el cálculo
 * completo (referencia, sin `pide`), y el porcentaje de la cartera sale del resumen de tenedores (V031). */
export async function cielo(ctx: Ctx, pide: PedidoCielo | null = null): Promise<Obj> {
  const hoy = await ctx.hoy(), w0 = lunes(hoy), cfg = await ctx.cfg();
  if ((await ctx.rol()) === null || (T(cfg, 'cieloOn') ?? 'true') === 'false') return { W: w0, proy: {}, hist: {}, personas: {}, yo: null };
  const mail = await ctx.email(), pme = await ctx.uow.perfil(mail);
  const me = pme ? ((pme.nombre ?? '') !== '' ? pme.nombre : pme.email) : null;
  // sin el resumen de tenedores al día, el porcentaje exige calcular todo: entonces no conviene acotar
  const pctGuardado = pide ? await pctCartera(ctx) : null;
  const acotado = pide && pctGuardado !== null ? await lectorCielo(ctx, me, pide) : null, leer = acotado ?? vis;
  const calc = await calculosBase(ctx, leer);
  const cx: Cx = { bit: {}, hit: {}, cmp: {}, cam: {}, rsk: {} };
  const push = <V>(m: Record<string, V[]>, k: string | null, v: V) => { if (k !== null) (m[k] ??= []).push(v); };
  for (const r of await leer(ctx, 'APIH_Bitacora')) if (informeSemanal(r.j) && (T(r.j, 'ini') ?? '') !== '') push(cx.bit, T(r.j, 'ini'), [(T(r.j, 'ts') ?? '').slice(0, 10), /sin novedades/i.test(T(r.j, 'texto') ?? '') ? 'nc' : 'real']);
  for (const r of await leer(ctx, 'APIH_Hitos')) push(cx.hit, T(r.j, 'ini'), r.j);
  for (const r of await leer(ctx, 'APIH_Compromisos')) push(cx.cmp, T(r.j, 'ini'), r.j);
  for (const r of await leer(ctx, 'APIH_Cambios')) push(cx.cam, T(r.j, 'ini'), r.j);
  for (const r of await leer(ctx, 'APIH_Riesgos')) if (T(r.j, 'estado') !== 'Cerrado') push(cx.rsk, T(r.j, 'ini'), { ...r.j, _crit: calc.riesgos?.[r.id]?.critico === true });
  const M: Record<string, Obj> = {}, imp: Obj = {}, proy: Obj = {}, hist: Obj = {}, sx: Record<string, (Obj | null)[]> = {}, ids: string[] = [];
  const activas = await fasesActivas(ctx);
  for (const r of await leer(ctx, 'APIH_Proyectos')) {
    const j = r.j; M[r.id] = j;
    if (impecable(cx, j, r.id)) imp[r.id] = true;
    if (!enCartera(j, activas)) continue;
    ids.push(r.id);
    const a: (Obj | null)[] = [];
    for (let wk = 0; wk <= 26; wk++) {
      const w = mas(w0, -7 * wk);
      if (((T(j, 'creada') ?? '0').slice(0, 10)) > mas(w, 6)) { a.push(null); continue; }
      a.push(await estrellas(ctx, cx, j, r.id, w, hoy, calc.ini?.[r.id]));
    }
    sx[r.id] = a;
    const st = a[0];
    if (st) { const { tope, ...rest } = st; proy[r.id] = { st: rest, tope: tope === true, lleno: lleno(st), act: act(cx, r.id, w0) }; }
    const h: any[] = [];
    for (let wk = 7; wk >= 0; wk--) { const o = sx[r.id][wk]; h.push(o ? [['dia', 'hit', 'cmp'].filter(q => o[q] === 'on').length, ['dia', 'hit', 'cmp'].filter(q => o[q] === 'off').length] : null); }
    hist[r.id] = h;
  }
  const per: Obj = {};
  // acotado: solo se conocen todos los proyectos de las personas pedidas, así que solo de ellas hay racha y nivel
  const lids = [...new Set(ids.map(i => T(M[i], 'lider') ?? '').filter(x => x !== '' && (!acotado || x === me || x === pide!.persona)))];
  for (const lid of lids) {
    let total = 0, racha = 0, run = true;
    const mios = ids.filter(i => T(M[i], 'lider') === lid);
    for (let wk = 1; wk <= 26; wk++) {
      const os = mios.map(i => sx[i][wk]).filter((o): o is Obj => o !== null);
      const ok = os.length > 0 && os.every(histOk);
      if (ok) total++;
      if (run) { if (ok) racha++; else run = false; }
    }
    if (!mios.some(i => { const l = lleno(sx[i][0]); return l === false; })) { racha++; total++; }
    const nivel = total >= 12 ? 'Chef ejecutivo' : total >= 4 ? 'Chef de partida' : total >= 1 ? 'Cocinero' : 'Pinche';
    per[lid] = { racha, total, nivel, sig: total >= 12 ? 12 : total >= 4 ? 12 : total >= 1 ? 4 : 1 };
  }
  // quien llama
  const ucfg = jd(await ctx.uow.row('APIH_Config', 'cfgU:' + mail));
  const fijo = T(isObj(cfg.fijos) ? cfg.fijos : {}, 'cieloMeta') ?? '';
  const uv = ucfg && isObj(ucfg.v) && isObj(ucfg.v.cfg) ? ucfg.v.cfg.cieloMeta : undefined;
  const meta = (['', '0', 'false'].includes(fijo) && typeof uv === 'number' ? uv : null) ?? (num(cfg, 'cieloMeta') || null) ?? CFG_DEF.cieloMeta;
  let on = 0, off = 0;
  for (const v of Object.values(proy)) for (const q of ['dia', 'hit', 'cmp', 'rsk', 'gob']) { if (v.st[q] === 'on') on++; if (v.st[q] === 'off') off++; }
  const pct = acotado ? pctGuardado! : on + off > 0 ? rnd(on / (on + off) * 100) : 0;
  let ins: Obj = {};
  if (me !== null) {
    let cs = 0;
    const mios = ids.filter(i => T(M[i], 'lider') === me);
    for (let wk = 0; wk <= 25; wk++) {
      const os = mios.map(i => sx[i][wk]).filter((o): o is Obj => o !== null);
      if (os.length === 0) break;
      if (os.every(o => o.hit !== 'off')) cs++; else break;
    }
    const aviso = (await leer(ctx, 'APIH_Cambios')).filter(r => T(r.j, 'solicita') === me && !vacio(r.j, 'fAnt') && !vacio(r.j, 'creada') && T(r.j, 'creada')! <= T(r.j, 'fAnt')!).length;
    const cump = (await leer(ctx, 'APIH_Compromisos')).filter(r => T(r.j, 'resp') === me && T(r.j, 'estado') === 'Cumplido' && !vacio(r.j, 'fechaReal') && !vacio(r.j, 'limite') && T(r.j, 'fechaReal')! <= T(r.j, 'limite')!).length;
    let cierres = 0, ms1 = 0, ms3 = 0;
    for (const k of Object.keys(M)) {
      const j = M[k]; if (T(j, 'estado') === 'Stand By' || T(j, 'lider') !== me) continue;
      if (impecable(cx, j, k)) cierres++;
      const nm = Array.isArray(j.michelin) ? j.michelin.length : 0;
      if (nm >= 1) ms1++; if (nm === 3) ms3++;
    }
    const sems = new Set<string>();
    for (const r of await leer(ctx, 'APIH_Bitacora')) if (T(r.j, 'autor') === me && T(r.j, 'tipo') === 'Actualización' && /^Actualización semanal/.test(T(r.j, 'texto') ?? '') && /^\d{4}-\d{2}-\d{2}/.test(T(r.j, 'ts') ?? '')) sems.add(lunes(T(r.j, 'ts')!.slice(0, 10)));
    const total = per[me]?.total ?? 0, racha = per[me]?.racha ?? 0, sem = sems.size;
    const it = (v: number, of: number) => ({ v: Math.min(v, of), of, ok: v >= of });
    ins = { p1: it(total, 1), r4: it(racha, 4), cs: it(cs, 4), av: it(aviso, 1), cu: it(cump, 10), ci: it(cierres, 1), bv: it(sem, 8), m1: it(ms1, 1), m3: it(ms3, 1), eq: { v: pct >= meta ? 1 : 0, of: 1, ok: pct >= meta } };
  }
  const pas = await pasos(ctx, calc, cx, M, proy, hoy);
  /* Importancia (0–100) de cada paso: base (urgencia + cercanía de la fecha + criticidad) + ajuste personal, acotada. Todo lo calcula el servidor. */
  const sem = ucfg && isObj(ucfg.v) && isObj(ucfg.v.sem) ? ucfg.v.sem : {};
  const ajs: Obj = isObj(sem.aj) ? sem.aj : {};
  for (const L of Object.values(pas)) for (const p of L as Obj[]) { p.base = impBase(p.u, p.f, String(p.tipo ?? ''), hoy); p.aj = ajDe(ajs, String(p.k)); p.pts = clamp100(p.base + p.aj); }
  /* Pendientes personales (viven en las preferencias de la persona): también los ordena el servidor */
  const tareas = arr(sem.t).filter((t: any) => isObj(t) && !t.hecha).map((t: any) => {
    const f = typeof t.f === 'string' && t.f !== '' ? t.f : null, u = f ? (f <= hoy ? 0 : /^\d{4}-\d{2}-\d{2}/.test(f) && dia(f) - dia(hoy) <= 7 ? 1 : 2) : 2;
    const base = impBase(u, f, String(t.cat ?? ''), hoy), aj = ajDe(ajs, 'T:' + t.id);
    return { k: 'T:' + t.id, u, tipo: t.cat, t: t.t, por: f ? (f < hoy ? 'Venció el ' : 'Fecha: ') + fzd(f, hoy) + '.' : 'Sin fecha.', prot: 'Tu lista personal', btn: 'Marcar hecho', act: 'tareahecha', d: { id: t.id }, f: f ?? '9999-12-31', tarea: t, base, aj, pts: clamp100(base + aj) };
  });
  return { W: w0, proy, hist, personas: per, impecables: imp, pasos: pas, tareas, yo: { nombre: me, meta, pct, insignias: me !== null ? ins : {} } };
}
