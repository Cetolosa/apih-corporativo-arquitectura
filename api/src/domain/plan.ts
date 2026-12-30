/* Plan de fases y avance de un proyecto (apih_fases_*, apih_avance_*, apih_ventanas, apih_set_rango_plan…). */
import { T, has, isArr, isObj, merge, objOr, arr, rnd, err, type Obj, jeq } from '../lib/j.js';
import { dia, ISO, iso, add } from '../lib/fecha.js';
import { Ctx, jd } from './ctx.js';

/** subfase fuera de la ventana de su fase (con NULL no hay comparación, como en SQL) */
export const fuera = (sf: Obj, w: Obj): boolean => { const a = T(sf, 'inicio'), b = T(sf, 'fin'); return (a !== null && a < w.ini) || (b !== null && b > w.fin); };
export const fechaFaseOk = (x: any): boolean =>
  isObj(x) && typeof x.ini === 'string' && typeof x.fin === 'string' && ISO.test(x.ini) && ISO.test(x.fin) && x.fin >= x.ini;

/** Hitos (objetos JSON) de una iniciativa */
export async function hitosDe(ctx: Ctx, id: string): Promise<Obj[]> {
  const out: Obj[] = [];
  for (const r of await ctx.uow.rowsDe1('APIH_Hitos', id)) { const j = jd(r); if (j) out.push(j); }
  return out;
}

/** apih_avance_fase: fracción 0..1 de la fase según sus hitos (null si la fase no tiene hitos ni subfases) */
export async function avanceFase(ctx: Ctx, p: Obj, id: string, f: string): Promise<number | null> {
  const hf = (await hitosDe(ctx, id)).filter(h => T(h, 'fase') === f).map(h => ({ sf: T(h, 'subfase'), c: T(h, 'completado') === 'true' }));
  const subs = arr(p.subfases).filter(s => T(s, 'fase') === f).map(s => T(s, 'id'));
  const u: number[] = [];
  for (const sid of subs) {
    const m = hf.filter(x => x.sf !== null && x.sf === sid);
    u.push(m.length ? m.filter(x => x.c).length / m.length : 0);
  }
  for (const x of hf) if (!subs.some(sid => sid !== null && sid === x.sf)) u.push(x.c ? 1 : 0);
  return u.length ? u.reduce((a, b) => a + b, 0) / u.length : null;
}

/** apih_avance_calc: avance ponderado por duración de fase */
export async function avanceCalc(ctx: Ctx, p: Obj, id: string): Promise<number> {
  if (T(p, 'tipo') === 'Propuesta') return 0;
  const fs = await ctx.fases(false), ff = objOr(p.fasesFechas);
  const faseAct = T(p, 'fase'), idx0 = faseAct === null ? -1 : fs.indexOf(faseAct), idx = idx0 >= 0 ? idx0 + 1 : null;
  const pesar = fs.every(f => fechaFaseOk(ff[f]));
  let w = 0, s = 0, k = 0;
  for (const f of fs) {
    k++;
    const peso = pesar ? Math.max(1, dia(ff[f].fin) - dia(ff[f].ini) + 1) : 1;
    let pr = await avanceFase(ctx, p, id, f);
    if (pr === null) pr = idx !== null && k < idx ? 1 : 0;
    w += peso; s += peso * pr;
  }
  return w > 0 ? rnd((s / w) * 100) : 0;
}

/** apih_avance_fila: reglas de avance que se aplican a cada escritura de un proyecto */
export async function avanceFila(ctx: Ctx, j0: Obj, id: string, hoy: string): Promise<Obj> {
  let j = j0;
  const c = await avanceCalc(ctx, j, id);
  const av = typeof j.avance === 'number' ? j.avance : 0;
  if (T(j, 'tipo') === 'Propuesta') return j;
  let m: number | null = typeof j.avanceManual === 'number' ? Math.max(0, Math.min(100, rnd(j.avanceManual))) : null;
  if (!has(j, 'avanceCalc') && m === null && rnd(av) > 0 && rnd(av) !== c) { m = rnd(av); j = merge(j, { avanceManual: m }); }
  if (T(j, 'estado') === 'Finalizado') {
    // el cierre queda en la curva (un punto por día); una edición posterior de un proyecto ya cerrado no agrega puntos
    const hc = isArr(j.hist) ? [...j.hist] : [], u = hc[hc.length - 1];
    if (u?.[1] !== 100 && (rnd(av) !== 100 || T(j, 'finReal') === hoy)) {
      if (u && String(u[0]) === hoy) hc[hc.length - 1] = [hoy, 100]; else hc.push([hoy, 100]);
      j = merge(j, { hist: hc });
    }
    return merge(j, { avance: 100, avanceCalc: c });
  }
  const ef = m ?? c;
  let h = isArr(j.hist) ? [...j.hist] : [];
  const n = h.length;
  if (rnd(av) !== ef || n === 0) {
    if (n > 0 && String(h[n - 1]?.[0]) === hoy) h[n - 1] = [hoy, ef]; else h.push([hoy, ef]);
    j = merge(j, { hist: h });
  }
  return merge(j, { avance: ef, avanceCalc: c });
}

/** apih_distribuir_fases */
export function distribuirFases(pIni: string, pFin: string, fs: string[]): Obj | null {
  const a = dia(pIni), b = dia(pFin), t = b - a + 1, n = fs.length;
  if (b < a || n === 0 || t < n) return null;   // cada fase necesita al menos un día
  const est4 = n === 4, pw = [15, 55, 15, 15];
  let c = a;
  const o: Obj = {};
  for (let k = 1; k <= n; k++) {
    let d: number, e: number;
    if (k === n) { d = t - (c - a); e = b; }
    else { d = Math.min(Math.max(1, rnd(est4 ? (t * pw[k - 1]) / 100 : t / n)), b - c + 1 - (n - k)); e = c + d - 1; }   // deja un día a cada fase que falta
    if (e < c) e = c;
    o[fs[k - 1]] = { ini: iso(c), fin: iso(e) };
    c = e + 1;
  }
  return o;
}

/** apih_set_rango_plan: mueve el rango del proyecto y reescala (o reparte) las fases y subfases */
export function setRangoPlan(i0: Obj, pIni: string, pFin: string, fs: string[]): Obj {
  let i = i0;
  const cur = objOr(i.fasesFechas);
  if (!ISO.test(pIni) || !ISO.test(pFin) || pFin < pIni) return merge(i, { inicioPlan: pIni === '' ? null : pIni, finPlan: pFin === '' ? null : pFin });
  const dias = dia(pFin) - dia(pIni) + 1;
  if (dias < fs.length) err(`el rango plan (${dias} día${dias === 1 ? '' : 's'}) no alcanza para las ${fs.length} fases: deja al menos ${fs.length} días entre inicio y fin`, 'finPlan');
  let explicita = fs.every(f => fechaFaseOk(cur[f]));
  let r0i = 0, r0f = 0;
  if (explicita) { r0i = Math.min(...fs.map(f => dia(cur[f].ini))); r0f = Math.max(...fs.map(f => dia(cur[f].fin))); }
  let ff: Obj | null;
  const ult = fs[fs.length - 1];
  if (explicita && r0f - r0i > 0) {
    const s0 = r0f - r0i, s1 = dia(pFin) - dia(pIni);
    ff = {};
    let prev: number | null = null;
    for (const [k, f] of fs.entries()) {
      const tope = dia(pFin) - (fs.length - 1 - k);
      let a = dia(pIni) + rnd(((dia(cur[f].ini) - r0i) * s1) / s0);
      let b = dia(pIni) + rnd(((dia(cur[f].fin) - r0i) * s1) / s0);
      if (prev !== null && a <= prev) a = prev + 1;
      a = Math.min(a, tope);
      b = Math.min(Math.max(a, b), tope);
      ff[f] = { ini: iso(a), fin: iso(b) }; prev = b;
    }
    ff[fs[0]] = { ...ff[fs[0]], ini: pIni };
    ff[ult] = { ...ff[ult], fin: pFin };
  } else ff = distribuirFases(pIni, pFin, fs);
  if (ff === null) return i;
  const nuevas: Obj[] = [];
  for (let sf of arr(i.subfases)) {
    const w = ff[T(sf, 'fase') ?? ''];
    if (w && fuera(sf, w)) {
      const sini = T(sf, 'inicio') ?? '', sfin = T(sf, 'fin') ?? '';
      let si = sini < w.ini ? w.ini : sini > w.fin ? w.ini : sini;
      let sfi = sfin > w.fin ? w.fin : sfin < si ? si : sfin;
      if (sfi < si) { si = w.ini; sfi = w.fin; }
      sf = merge(sf, { inicio: si, fin: sfi });
    }
    nuevas.push(sf);
  }
  const vals = Object.values(ff) as Obj[];
  i = merge(i, { fasesFechas: ff, inicioPlan: vals.map(v => v.ini).sort()[0], finPlan: vals.map(v => v.fin).sort().slice(-1)[0] });
  if (nuevas.length > 0) i = merge(i, { subfases: nuevas });
  return i;
}

/** apih_mover_fin_plan */
export function moverFinPlan(i: Obj, pFin: string, fs: string[]): Obj {
  if (T(i, 'tipo') === 'Propuesta') return merge(i, { finPlan: pFin });
  const ff = objOr(i.fasesFechas), ult = fs[fs.length - 1];
  if (fs.every(f => fechaFaseOk(ff[f])) && pFin >= ff[ult].ini) {
    const nf = { ...ff, [ult]: { ...ff[ult], fin: pFin } };
    const vals = Object.values(nf) as Obj[];
    return merge(i, { fasesFechas: nf, finPlan: vals.map(v => v.fin).sort().slice(-1)[0], inicioPlan: vals.map(v => v.ini).sort()[0] });
  }
  return setRangoPlan(i, T(i, 'inicioPlan') ?? '', pFin, fs);
}

/** '' si mover el fin plan de un proyecto es posible; si no, el motivo (la subfase que quedaría fuera de su fase) */
export function errorMoverFin(i: Obj, pFin: string, fs: string[]): string {
  const m = moverFinPlan(i, pFin, fs), ff = objOr(m.fasesFechas);
  for (const sf of arr(m.subfases)) {
    const w = ff[T(sf, 'fase') ?? ''];
    if (w && fuera(sf, w)) return `la subfase «${T(sf, 'nombre') ?? ''}» (${T(sf, 'inicio')} → ${T(sf, 'fin')}) quedaría fuera de ${T(sf, 'fase')} (${w.ini} → ${w.fin}): reprograma la subfase antes de cambiar el fin`;
  }
  return '';
}

/** apih_ventanas: ventana de cada fase (fechas, hitos y avance) */
export async function ventanas(ctx: Ctx, p: Obj, id: string, prop: boolean): Promise<Obj[]> {
  const fs = await ctx.fases(prop), n = fs.length, ff = isObj(p.fasesFechas) ? p.fasesFechas : {};
  const faseAct = T(p, 'fase'), idx0 = faseAct === null ? -1 : fs.indexOf(faseAct), idx = idx0 >= 0 ? idx0 + 1 : null;
  const hitos = await hitosDe(ctx, id);
  let prev: string | null = null;
  const sal: Obj[] = [];
  for (let k = 1; k <= n; k++) {
    const f = fs[k - 1];
    const hs = hitos.filter(h => T(h, 'fase') === f);
    const fechas = hs.map(h => T(h, 'fecha')).filter((x): x is string => !!x);
    const hf = fechas.length ? fechas.reduce((a, b) => (a < b ? a : b)) : null, hl = fechas.length ? fechas.reduce((a, b) => (a > b ? a : b)) : null;
    const nh = hs.length, dn = hs.filter(h => T(h, 'completado') === 'true').length;
    const nz = (s: string | null) => (s === null || s === '' ? null : s);
    let ini: string | null = k === 1 ? (nz(T(p, 'inicioPlan')) ?? (prop ? nz(T(p, 'creada')) : null) ?? hf) : prev !== null ? add(prev, 1) : hf;
    let fin: string | null = hl !== null ? hl : k === n ? (nz(T(p, 'finPlan')) ?? ini) : ini;
    if (ini !== null && fin !== null && fin < ini) fin = ini;
    if (ini === null) ini = fin;
    const expl = fechaFaseOk(ff[f]);
    if (expl) { ini = ff[f].ini; fin = ff[f].fin; }
    if (fin !== null) prev = fin;
    const pr = await avanceFase(ctx, p, id, f);
    sal.push({ fase: f, ini, fin, explicita: expl, hitos: nh, done: dn, unidades: pr !== null, avance: rnd((pr ?? (idx !== null && k < idx ? 1 : 0)) * 100) });
  }
  return sal;
}

/** apih_fases_materializadas: fechas explícitas a partir de las ventanas actuales (o del rango plan) */
export async function fasesMaterializadas(ctx: Ctx, p: Obj, id: string): Promise<Obj | null> {
  const v = await ventanas(ctx, p, id, false);
  if (v.some(x => x.ini == null || x.fin == null)) {
    if (ISO.test(T(p, 'inicioPlan') ?? '') && ISO.test(T(p, 'finPlan') ?? '')) return distribuirFases(T(p, 'inicioPlan')!, T(p, 'finPlan')!, await ctx.fases(false));
    return null;
  }
  const ff: Obj = {};
  let prev: number | null = null;
  for (const x of v) {
    let a = dia(x.ini), b = dia(x.fin);
    if (prev !== null && a <= prev) a = prev + 1;
    if (b < a) b = a;
    ff[x.fase] = { ini: iso(a), fin: iso(b) }; prev = b;
  }
  return ff;
}

/** apih_fases_error: '' si las fechas de fase son coherentes */
export async function fasesError(ctx: Ctx, p: Obj, ff: Obj): Promise<string> {
  const fs = await ctx.fases(T(p, 'tipo') === 'Propuesta');
  let pf: string | null = null, pfin: string | null = null;
  const fmt = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
  for (const f of fs) {
    const x = ff[f];
    if (!isObj(x) || !ISO.test(T(x, 'ini') ?? '') || !ISO.test(T(x, 'fin') ?? '')) return 'La fase ' + f + ' necesita inicio y fin';
    if (x.fin < x.ini) return 'En ' + f + ' el fin no puede ser anterior al inicio';
    if (pfin !== null && x.ini <= pfin) return 'La fase ' + f + ' debe empezar después de que termine ' + pf + ' (' + fmt(pfin) + ')';
    pf = f; pfin = x.fin;
  }
  for (const sf of arr(p.subfases)) {
    const w = ff[T(sf, 'fase') ?? ''];
    if (w && fuera(sf, w))
      return 'La subfase «' + (T(sf, 'nombre') ?? '') + '» quedaría fuera de ' + T(sf, 'fase') + ' (' + fmt(w.ini) + ' → ' + fmt(w.fin) + '): ajústala primero';
  }
  return '';
}
export { jeq };
